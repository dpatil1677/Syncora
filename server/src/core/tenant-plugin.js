import mongoose from 'mongoose';
import { getContext } from './context.js';

export class TenantScopeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TenantScopeError';
  }
}

const SCOPED_QUERIES = [
  'find',
  'findOne',
  'findOneAndUpdate',
  'findOneAndDelete',
  'updateOne',
  'updateMany',
  'deleteOne',
  'deleteMany',
  'countDocuments',
  'distinct',
];
const UPDATES = ['findOneAndUpdate', 'updateOne', 'updateMany'];

// These reach collections the plugin cannot filter. Use separate queries or populate().
const CROSS_COLLECTION_STAGES = ['$lookup', '$graphLookup', '$unionWith', '$out', '$merge'];

function currentScope(modelName) {
  const { tenantId, unscoped } = getContext();
  if (unscoped) return null;
  if (!tenantId) {
    throw new TenantScopeError(`${modelName} was accessed without an organization context.`);
  }
  return new mongoose.Types.ObjectId(String(tenantId));
}

function containsKey(value, keys) {
  if (Array.isArray(value)) return value.some((v) => containsKey(v, keys));
  if (value === null || typeof value !== 'object' || value._bsontype) return false;
  return Object.entries(value).some(([k, v]) => keys.includes(k) || containsKey(v, keys));
}

/**
 * Makes a collection tenant-owned. Every read and write is limited to the current
 * organization, and access outside an organization context throws instead of leaking.
 * Native driver access (Model.collection) bypasses this, so application code must not use it.
 */
export function tenantPlugin(schema) {
  schema.add({
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      immutable: true,
    },
  });

  schema.pre(SCOPED_QUERIES, function scopeQuery() {
    const tenantId = currentScope(this.model.modelName);
    // $and cannot be overridden by anything else in the caller's filter.
    if (tenantId) this.and([{ organizationId: tenantId }]);
  });

  schema.pre(UPDATES, function protectOwnership() {
    const update = this.getUpdate();
    if (Array.isArray(update)) {
      throw new TenantScopeError('Pipeline updates are not allowed on tenant collections.');
    }
    // $setOnInsert is excluded: mongoose adds it for upserts, and the filter pins the tenant.
    const { $setOnInsert, ...rest } = update ?? {};
    const renamesOntoIt = Object.values(rest.$rename ?? {}).includes('organizationId');
    if (renamesOntoIt || containsKey(rest, ['organizationId'])) {
      throw new TenantScopeError('organizationId cannot be changed.');
    }
    if ($setOnInsert?.organizationId) {
      throw new TenantScopeError('organizationId is set from the request context.');
    }
  });

  const assign = (doc, modelName) => {
    const tenantId = currentScope(modelName);
    if (!tenantId) return; // unscoped code must set organizationId itself; `required` enforces it
    if (!doc.organizationId) doc.organizationId = tenantId;
    else if (!tenantId.equals(String(doc.organizationId))) {
      throw new TenantScopeError(`${modelName} belongs to another organization.`);
    }
  };

  schema.pre('validate', function assignOnValidate() {
    if (this.$isSubdocument) return;
    assign(this, this.constructor.modelName);
  });
  schema.pre('save', function checkOnSave() {
    if (this.$isSubdocument) return;
    assign(this, this.constructor.modelName);
  });
  schema.pre('insertMany', function assignOnInsert(docs) {
    for (const doc of Array.isArray(docs) ? docs : [docs]) assign(doc, this.modelName);
  });

  schema.pre('aggregate', function scopeAggregate() {
    const tenantId = currentScope(this.model().modelName);
    if (!tenantId) return;
    if (containsKey(this.pipeline(), CROSS_COLLECTION_STAGES)) {
      throw new TenantScopeError('Cross-collection stages are not allowed on tenant collections.');
    }
    this.pipeline().unshift({ $match: { organizationId: tenantId } });
  });

  const block = (name) => () => {
    throw new TenantScopeError(`${name} is not supported on tenant collections.`);
  };
  schema.pre('bulkWrite', block('bulkWrite'));
  for (const op of ['estimatedDocumentCount', 'replaceOne', 'findOneAndReplace']) {
    schema.pre(op, block(op));
  }
}

/** Confirms that a referenced record exists in the current organization. */
export async function belongsToTenant(Model, id) {
  return Boolean(await Model.exists({ _id: id }));
}
