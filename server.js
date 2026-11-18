
const express = require("express");
const cors = require("cors");
const db = require("./db");
const app = express();

app.use(cors());
app.use(express.json());

const quotationRoutes = require("./quotationRoutes");
app.use("/api/quotations", quotationRoutes); 

const invoiceRoutes = require("./invoiceRoutes");
app.use("/api/invoices", invoiceRoutes);

const customerRoutes = require("./customerRoutes");
app.use("/api/customers", customerRoutes);

const authRoutes = require("./authRoutes");
app.use("/api/auth", authRoutes);

app.get("/", (req, res) => {
    res.send("Quotation Management System API is running!");
});

app.get("/api/test-db", async (req, res) => {
    try {
        const [rows] = await db.query("SELECT 1 AS result");

        res.json({
            success: true,
            message: "MySQL connected successfully!",
            data: rows
        });
    } catch (err) {
        console.error("Database query failed:", err.message);
        res.status(500).json({
            success: false,
            message: "Database connection failed"
        });
    }
});

const PORT = 5000;

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
