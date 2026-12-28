import mongoose from 'mongoose';
import { tenantPlugin } from '../core/tenant-plugin.js';

export const caseInsensitive = { locale: 'en', strength: 2 };

/** Defines a collection owned by one organization. See core/tenant-plugin.js. */
export function tenantModel(name, definition, configure = () => {}, options = { timestamps: true }) {
  const schema = new mongoose.Schema(definition, options);
  schema.plugin(tenantPlugin);
  configure(schema);
  return mongoose.model(name, schema);
}
