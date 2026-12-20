require("dotenv").config();
const http = require("http");
const express = require("express");
const cors = require("cors");
const connectDB = require("./config/db");
const { errorHandler, notFound } = require("./middleware/errorHandler");
const { protect } = require("./middleware/auth");
const { updateUserCurrency } = require("./controllers/currencyController");
const { initSocket } = require("./socket");

const authRoutes = require("./routes/authRoutes");
const categoryRoutes = require("./routes/categoryRoutes");
const transactionRoutes = require("./routes/transactionRoutes");
const analyticsRoutes = require("./routes/analyticsRoutes");
const budgetRoutes = require("./routes/budgetRoutes");
const budgetMonitorRoutes = require("./routes/budgetMonitorRoutes");
const currencyRoutes = require("./routes/currencyRoutes");
const goalRoutes = require("./routes/goalRoutes");
const contributionRoutes = require("./routes/contributionRoutes");
const chatRoutes = require("./routes/chatRoutes");
const householdRoutes = require("./routes/householdRoutes");
const auditRoutes = require("./routes/auditRoutes");
const reportRoutes = require("./routes/reportRoutes");

const app = express();

app.use(
  cors({
    origin: process.env.CLIENT_URL || "http://localhost:5173",
    credentials: true,
  })
);
app.use(express.json());

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.use("/api/auth", authRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/transactions", transactionRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/budgets", budgetRoutes);
app.use("/api/budget-monitor", budgetMonitorRoutes);
app.use("/api/currency", currencyRoutes);
// Direct alias for PATCH /api/user/currency
app.patch("/api/user/currency", protect, updateUserCurrency);
app.use("/api/goals", goalRoutes);
app.use("/api/goals/:goalId/contributions", contributionRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/households", householdRoutes);
app.use("/api/audit", auditRoutes);
app.use("/api/reports", reportRoutes);

app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;
const server = http.createServer(app);
initSocket(server);

connectDB().then(() => {
  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
});
