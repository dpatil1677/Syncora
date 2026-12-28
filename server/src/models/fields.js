import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// Money is always a whole number of minor units (paise, cents). Calendar dates are
// 'YYYY-MM-DD' strings, so they mean the same day in every time zone.
export const money = { type: Number, min: 0, validate: (v) => v === null || Number.isSafeInteger(v) };
export const userRef = { type: ObjectId, ref: 'User', required: true };

/** Contact details frozen into an issued document. */
export const party = { name: String, email: String, phone: String, address: String, website: String };

/** Lines and totals of a quotation or invoice. */
export const lineItemFields = {
  items: [
    {
      _id: false,
      description: { type: String, required: true },
      quantity: { type: Number, required: true },
      unitPrice: { ...money, required: true },
      taxRate: { type: Number, required: true },
      amount: { ...money, required: true },
    },
  ],
  subtotal: { ...money, required: true },
  tax: { ...money, required: true },
  total: { ...money, required: true },
};
