const mongoose = require("mongoose");

const goalSuggestionSchema = new mongoose.Schema(
  {
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Service",
      default: null,
    },
    serviceName: {
      type: String,
      required: true,
      trim: true,
    },
    serviceNameLower: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    normalizedTitle: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    source: {
      type: String,
      enum: ["preset", "clinic"],
      default: "preset",
    },
    usageCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

goalSuggestionSchema.index(
  { serviceNameLower: 1, normalizedTitle: 1 },
  { unique: true }
);
goalSuggestionSchema.index({ serviceNameLower: 1, isActive: 1, usageCount: -1 });

module.exports = mongoose.model("GoalSuggestion", goalSuggestionSchema);
