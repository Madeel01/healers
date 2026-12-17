const mongoose = require("mongoose");

const goalSchema = new mongoose.Schema({
  _id: {
    type: mongoose.Schema.Types.ObjectId,
    auto: true,
  },
  title: {
    type: String,
    required: true,
  },
  status: {
    type: String,
    enum: ["pending", "in_progress", "completed"],
    default: "pending",
  },
  progress: {
    type: Number,
    default: 0,
    min: [0, "Progress cannot be less than 0"],
    max: [100, "Progress cannot exceed 100"],
  },
});

const programSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    therapistId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Service",
      default: null,
    },
    programName: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: "",
    },
    therapistTitle: {
      type: String,
      default: "Therapist",
    },
    therapistDescription: {
      type: String,
      default: "",
    },
    programGoals: [goalSchema],
    approvalStatus: {
      type: String,
      enum: ["approved", "pending", "rejected"],
      default: "approved",
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    createdByRole: {
      type: String,
      enum: ["Admin", "Manager", "Therapist"],
      default: "Admin",
    },
    rejectionReason: {
      type: String,
      default: "",
      trim: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    resubmittedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  { timestamps: true }
);

programSchema.index({ approvalStatus: 1, createdAt: -1 });
programSchema.index({ therapistId: 1, approvalStatus: 1, updatedAt: -1 });
programSchema.index({ userId: 1, therapistId: 1, approvalStatus: 1 });

module.exports = mongoose.model("Program", programSchema);
