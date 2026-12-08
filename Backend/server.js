const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const path = require("path");
// require("dotenv").config();

const authRoutes = require("./routes/authRoutes");
const adminRoutes = require("./routes/adminRoutes");
const therapistRoutes = require("./routes/therapistRoutes");
const schedulingRoutes = require("./routes/schedulingRoutes");
const childRoutes = require("./routes/childRoutes");
const chatRoutes = require("./routes/chatRoutes");
const invoiceRoutes = require("./routes/invoiceRoute");
const publicRoutes = require("./routes/publicRoutes");
require("dotenv").config({ path: path.join(__dirname, ".env"), override: true });

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});
// const MONGO_URI = "mongodb+srv://thehealerskpk_db_user:LtNEh6OflcIdLthE@healers.h6wruvp.mongodb.net/HEALERS?retryWrites=true&w=majority&appName=Healers";
const MONGO_URI = (process.env.MONGO_URI || "").trim();
if (!MONGO_URI.startsWith("mongodb")) {
  console.error("Bad MONGO_URI:", JSON.stringify(MONGO_URI));
  process.exit(1);
}
mongoose
  .connect(MONGO_URI)
  .then(() => {
    console.log("MongoDB Connected Successfully");
    // require("./jobs/cleanupPendingUploads")();
    try {
      // require("./jobs/monthlyInvoiceJob").test("mahnoor@gmail.com");
      require("./jobs/appointmentReminderJob").start();
      require("./jobs/scheduledBroadcasts").start();
      require("./jobs/monthlyInvoiceJob").start();
    } catch (err) {
      console.error("Scheduled broadcast startup error:", err);
    }
  })
  .catch((err) => {
    console.error("MongoDB Connection Error:", err.message);
    process.exit(1);
  });
app.get("/", (req, res) => {
  res.status(200).json({
    status: "success",
    message: "Healers Institution API is running smoothly",
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/therapist", therapistRoutes);
app.use("/api/scheduling", schedulingRoutes);
app.use("/assets/broadcasts", express.static(path.join(__dirname, "assets", "broadcasts")));
app.use("/api/child", childRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/public", publicRoutes);
app.use("/api/admin_invoice", invoiceRoutes);

app.use((req, res, next) => {
  res.status(404).json({ message: `Cannot find ${req.originalUrl} on this server` });
});

app.use((err, req, res, next) => {
  console.error("Unhandled Error:", err.stack);
  res.status(err.status || 500).json({
    message: err.message || "Internal Server Error",
  });
});
const PORT = process.env.PORT || 5000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Server listening on port ${PORT}`);
});