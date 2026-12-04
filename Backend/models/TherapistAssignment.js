const mongoose = require("mongoose");

const therapistAssignmentSchema = new mongoose.Schema(
  {
    // batchId: {
    //   type: mongoose.Schema.Types.ObjectId,
    //   ref: "Batch",
    //   required: true,
    // },
    therapistId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    childIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    specialty: {
      type: String,
      required: false,
      trim: true,
    },

    maxChildren: {
      type: Number,
      required: false,
      default: 0,
    },
    sessionFees: {
      "30":  { type: Number, min: [0, "Fee cannot be negative."], default: null },
      "45":  { type: Number, min: [0, "Fee cannot be negative."], default: null },
      "60":  { type: Number, min: [0, "Fee cannot be negative."], default: null },
      "90":  { type: Number, min: [0, "Fee cannot be negative."], default: null },
      "120": { type: Number, min: [0, "Fee cannot be negative."], default: null },
    },
  },
  {
    timestamps: true,
  }
);
// therapistAssignmentSchema.index(
//   { batchId: 1, therapistId: 1, specialty: 1 },
//   { unique: true }
// );
therapistAssignmentSchema.index({ therapistId: 1 });
module.exports = mongoose.model(
  "TherapistAssignment",
  therapistAssignmentSchema
);
