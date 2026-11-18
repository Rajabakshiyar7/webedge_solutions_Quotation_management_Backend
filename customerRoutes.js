
const express = require("express");
const db = require("./db");
const authenticate = require("./authMiddleware");

const router = express.Router();

router.get("/", authenticate, async (req, res) => {
    try {
        const [customers] = await db.query(
            "SELECT * FROM customers ORDER BY customer_id DESC"
        );

        res.json({
            success: true,
            data: customers
        });
    } catch (error) {
        console.error("Get customers error:", error.message);
        res.status(500).json({
            success: false,
            message: "Could not fetch customers"
        });
    }
});

router.post("/", authenticate, async (req, res) => {
    try {
        const { customer_name, company_name, email, phone, address } = req.body;

        if (!customer_name) {
            return res.status(400).json({
                success: false,
                message: "Customer name is required"
            });
        }

        const [result] = await db.query(
            `INSERT INTO customers
            (customer_name, company_name, email, phone, address)
            VALUES (?, ?, ?, ?, ?)`,
            [
                customer_name,
                company_name || null,
                email || null,
                phone || null,
                address || null
            ]
        );

        res.status(201).json({
            success: true,
            message: "Customer created successfully",
            customer_id: result.insertId
        });
    } catch (error) {
        console.error("Create customer error:", error.message);
        res.status(500).json({
            success: false,
            message: "Could not create customer"
        });
    }
});

router.put("/:id", authenticate, async (req, res) => {
    try {
        const { customer_name, company_name, email, phone, address } = req.body;
        const { id } = req.params;

        if (!customer_name) {
            return res.status(400).json({
                success: false,
                message: "Customer name is required"
            });
        }

        const [result] = await db.query(
            `UPDATE customers
             SET customer_name = ?, company_name = ?, email = ?, phone = ?, address = ?
             WHERE customer_id = ?`,
            [
                customer_name,
                company_name || null,
                email || null,
                phone || null,
                address || null,
                id
            ]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Customer not found"
            });
        }

        res.json({
            success: true,
            message: "Customer updated successfully"
        });
    } catch (error) {
        console.error("Update customer error:", error.message);
        res.status(500).json({
            success: false,
            message: "Could not update customer"
        });
    }
});

router.delete("/:id", authenticate, async (req, res) => {
    try {
        const { id } = req.params;

        const [result] = await db.query(
            "DELETE FROM customers WHERE customer_id = ?",
            [id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Customer not found"
            });
        }

        res.json({
            success: true,
            message: "Customer deleted successfully"
        });
    } catch (error) {
        console.error("Delete customer error:", error.message);
        res.status(500).json({
            success: false,
            message: "Could not delete customer"
        });
    }
});

module.exports = router;
