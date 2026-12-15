const mongoose = require("mongoose");

const replySchema = new mongoose.Schema(
  {
    repliedBy: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: "User",
    },

    repliedByRole: {
      type: String,
      required: true,
      enum: ["Child", "Therapist", "Admin"],
    },

    message: {
      type: String,
      required: true,
      trim: true,
    },
  },
  {
    timestamps: true,
  },
);
const feedbackSchema = new mongoose.Schema(
  {
    therapistId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    childId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    appointmentId: {
      type: String,
      required: true,
    },
    category: {
      type: String,
      required: true,
    },
    notes: {
      type: String,
      required: false,
      default: null,
    },
    mood: {
      type: String,
      enum: ["Happy", "Neutral", "Sad", "Anxious", "Calm", "Frustrated", "Excited"],
      default: "Neutral",
    },
    isVisibleToParent: {
      type: Boolean,
      default: true,
    },
    rating: {
      type: Number,
      default: 5,
    },
    isSeen: [
      {
        userId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          required: true,
        },
        seenAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    replies: [replySchema],
  },
  { timestamps: true },
);

feedbackSchema.index({ appointmentId: 1, childId: 1 });

module.exports = mongoose.model("Feedback", feedbackSchema);
