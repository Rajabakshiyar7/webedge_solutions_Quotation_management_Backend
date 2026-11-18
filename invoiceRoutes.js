
const express = require("express");
const router = express.Router();

const PDFDocument = require("pdfkit");
const db = require("./db");
const authenticate = require("./authMiddleware");
const path = require("path");

const logoPath = path.join(__dirname, "assets", "company logo.png");


// CREATE INVOICE
router.post("/", authenticate, async (req, res) => {
    const {
        customer_id,
        quotation_id,
        invoice_date,
        due_date,
        tax_rate = 0,
        payment_received = 0,
        payment_mode,
        notes,
        items,
        bill_to_name,
        bill_to_company,
        bill_to_email,
        bill_to_phone,
        bill_to_address
    } = req.body;

    if (
        !customer_id ||
        !invoice_date ||
        !Array.isArray(items) ||
        items.length === 0
    ) {
        return res.status(400).json({
            success: false,
            message: "Customer, invoice date and at least one item are required"
        });
    }

    const tax = Number(tax_rate);
    const received = Number(payment_received);

    if (!Number.isFinite(tax) || tax < 0 || tax > 100) {
        return res.status(400).json({
            success: false,
            message: "Tax rate must be between 0 and 100"
        });
    }

    if (!Number.isFinite(received) || received < 0) {
        return res.status(400).json({
            success: false,
            message: "Payment received must be a valid non-negative amount"
        });
    }

    for (const item of items) {
        if (
            !item.item_name ||
            !Number.isFinite(Number(item.quantity)) ||
            Number(item.quantity) <= 0 ||
            !Number.isFinite(Number(item.unit_price)) ||
            Number(item.unit_price) < 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Each item needs a name, positive quantity and valid unit price"
            });
        }
    }

    const subtotal = items.reduce(
        (sum, item) =>
            sum + Number(item.quantity) * Number(item.unit_price),
        0
    );

    const taxAmount = subtotal * tax / 100;
    const totalAmount = subtotal + taxAmount;

    if (received > totalAmount) {
        return res.status(400).json({
            success: false,
            message: "Payment received cannot exceed the invoice total"
        });
    }

    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        // GET CUSTOMER DETAILS
        const [customers] = await connection.query(
            `SELECT customer_id, customer_name, company_name, email, phone, address
             FROM customers
             WHERE customer_id = ?`,
            [customer_id]
        );

        if (customers.length === 0) {
            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Customer not found"
            });
        }

        const customer = customers[0];

        // CUSTOM BILL TO DETAILS OR CUSTOMER DEFAULTS
        const billToName = bill_to_name ?? customer.customer_name;
        const billToCompany = bill_to_company ?? customer.company_name;
        const billToEmail = bill_to_email ?? customer.email;
        const billToPhone = bill_to_phone ?? customer.phone;
        const billToAddress = bill_to_address ?? customer.address;

        // OPTIONAL QUOTATION LINK
        if (quotation_id) {
            const [quotations] = await connection.query(
                `SELECT quotation_id, customer_id
                 FROM quotations
                 WHERE quotation_id = ?`,
                [quotation_id]
            );

            if (
                quotations.length === 0 ||
                Number(quotations[0].customer_id) !== Number(customer_id)
            ) {
                await connection.rollback();

                return res.status(400).json({
                    success: false,
                    message: "Quotation not found or does not belong to this customer"
                });
            }
        }

        const invoiceNumber = `INV-${Date.now()}`;

        // INSERT INVOICE
        const [result] = await connection.query(
            `INSERT INTO invoices
            (
                invoice_number,
                customer_id,
                created_by,
                quotation_id,
                invoice_date,
                due_date,
                subtotal,
                tax_rate,
                tax_amount,
                total_amount,
                payment_received,
                payment_mode,
                notes,
                bill_to_name,
                bill_to_company,
                bill_to_email,
                bill_to_phone,
                bill_to_address
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                invoiceNumber,
                customer_id,
                req.user.user_id,
                quotation_id || null,
                invoice_date,
                due_date || null,
                subtotal,
                tax,
                taxAmount,
                totalAmount,
                received,
                payment_mode || null,
                notes || null,
                billToName,
                billToCompany,
                billToEmail,
                billToPhone,
                billToAddress
            ]
        );

        const invoiceId = result.insertId;

        // INSERT INVOICE ITEMS
        for (const item of items) {
            const quantity = Number(item.quantity);
            const unitPrice = Number(item.unit_price);
            const amount = quantity * unitPrice;

            await connection.query(
                `INSERT INTO invoice_items
                (invoice_id, item_name, description, quantity, unit_price, amount)
                VALUES (?, ?, ?, ?, ?, ?)`,
                [
                    invoiceId,
                    item.item_name,
                    item.description || null,
                    quantity,
                    unitPrice,
                    amount
                ]
            );
        }

        await connection.commit();

        res.status(201).json({
            success: true,
            message: "Invoice created successfully",
            invoice_id: invoiceId,
            invoice_number: invoiceNumber,
            subtotal,
            tax_rate: tax,
            tax_amount: taxAmount,
            total_amount: totalAmount,
            payment_received: received,
            balance_due: totalAmount - received,
            bill_to: {
                name: billToName,
                company: billToCompany,
                email: billToEmail,
                phone: billToPhone,
                address: billToAddress
            }
        });

    } catch (error) {
        if (connection) await connection.rollback();

        console.error("Create invoice error:", error.message);

        res.status(500).json({
            success: false,
            message: "Could not create invoice"
        });

    } finally {
        if (connection) connection.release();
    }
});


// GET ALL INVOICES
router.get("/", authenticate, async (req, res) => {
    try {
        const [invoices] = await db.query(`
            SELECT
                i.*,
                c.customer_name,
                c.company_name
            FROM invoices i
            JOIN customers c
                ON i.customer_id = c.customer_id
            ORDER BY i.created_at DESC
        `);

        res.json({
            success: true,
            data: invoices
        });

    } catch (error) {
        console.error("Get invoices error:", error.message);

        res.status(500).json({
            success: false,
            message: "Could not fetch invoices"
        });
    }
});


// GET INVOICE BY ID
router.get("/:id", authenticate, async (req, res) => {
    try {
        const { id } = req.params;

        const [[invoice]] = await db.query(`
            SELECT
                i.*,
                c.customer_name,
                c.company_name,
                c.email,
                c.phone,
                c.address,
                u.full_name AS created_by_name
            FROM invoices i
            JOIN customers c
                ON i.customer_id = c.customer_id
            JOIN users u
                ON i.created_by = u.user_id
            WHERE i.invoice_id = ?
        `, [id]);

        if (!invoice) {
            return res.status(404).json({
                success: false,
                message: "Invoice not found"
            });
        }

        // FALLBACK FOR OLDER INVOICES
        invoice.bill_to_name =
            invoice.bill_to_name ?? invoice.customer_name;

        invoice.bill_to_company =
            invoice.bill_to_company ?? invoice.company_name;

        invoice.bill_to_email =
            invoice.bill_to_email ?? invoice.email;

        invoice.bill_to_phone =
            invoice.bill_to_phone ?? invoice.phone;

        invoice.bill_to_address =
            invoice.bill_to_address ?? invoice.address;

        const [items] = await db.query(
            "SELECT * FROM invoice_items WHERE invoice_id = ?",
            [id]
        );

        res.json({
            success: true,
            data: {
                ...invoice,
                balance_due:
                    Number(invoice.total_amount) -
                    Number(invoice.payment_received),
                items
            }
        });

    } catch (error) {
        console.error("Get invoice error:", error.message);

        res.status(500).json({
            success: false,
            message: "Could not fetch invoice"
        });
    }
});


// UPDATE INVOICE
router.put("/:id", authenticate, async (req, res) => {
    const { id } = req.params;

    const {
        customer_id,
        quotation_id,
        invoice_date,
        due_date,
        tax_rate = 0,
        payment_received = 0,
        payment_mode,
        notes,
        items,
        bill_to_name,
        bill_to_company,
        bill_to_email,
        bill_to_phone,
        bill_to_address
    } = req.body;

    if (
        !customer_id ||
        !invoice_date ||
        !Array.isArray(items) ||
        items.length === 0
    ) {
        return res.status(400).json({
            success: false,
            message: "Customer, invoice date and items are required"
        });
    }

    const tax = Number(tax_rate);
    const received = Number(payment_received);

    if (
        !Number.isFinite(tax) ||
        tax < 0 ||
        tax > 100 ||
        !Number.isFinite(received) ||
        received < 0
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid tax rate or payment amount"
        });
    }

    let subtotal = 0;

    for (const item of items) {
        const quantity = Number(item.quantity);
        const unitPrice = Number(item.unit_price);

        if (
            !item.item_name ||
            !Number.isFinite(quantity) ||
            quantity <= 0 ||
            !Number.isFinite(unitPrice) ||
            unitPrice < 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid invoice item details"
            });
        }

        subtotal += quantity * unitPrice;
    }

    const taxAmount = subtotal * tax / 100;
    const totalAmount = subtotal + taxAmount;

    if (received > totalAmount) {
        return res.status(400).json({
            success: false,
            message: "Payment received cannot exceed invoice total"
        });
    }

    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [existing] = await connection.query(
            "SELECT invoice_id FROM invoices WHERE invoice_id = ?",
            [id]
        );

        if (existing.length === 0) {
            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Invoice not found"
            });
        }

        // GET CUSTOMER DETAILS
        const [customers] = await connection.query(
            `SELECT customer_id, customer_name, company_name, email, phone, address
             FROM customers
             WHERE customer_id = ?`,
            [customer_id]
        );

        if (customers.length === 0) {
            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Customer not found"
            });
        }

        const customer = customers[0];

        // CUSTOM BILL TO DETAILS OR CUSTOMER DEFAULTS
        const billToName = bill_to_name ?? customer.customer_name;
        const billToCompany = bill_to_company ?? customer.company_name;
        const billToEmail = bill_to_email ?? customer.email;
        const billToPhone = bill_to_phone ?? customer.phone;
        const billToAddress = bill_to_address ?? customer.address;

        // OPTIONAL QUOTATION LINK
        if (quotation_id) {
            const [quotation] = await connection.query(
                `SELECT quotation_id
                 FROM quotations
                 WHERE quotation_id = ? AND customer_id = ?`,
                [quotation_id, customer_id]
            );

            if (quotation.length === 0) {
                await connection.rollback();

                return res.status(400).json({
                    success: false,
                    message: "Quotation not found for this customer"
                });
            }
        }

        // UPDATE INVOICE
        await connection.query(
            `UPDATE invoices SET
                customer_id = ?,
                quotation_id = ?,
                invoice_date = ?,
                due_date = ?,
                subtotal = ?,
                tax_rate = ?,
                tax_amount = ?,
                total_amount = ?,
                payment_received = ?,
                payment_mode = ?,
                notes = ?,
                bill_to_name = ?,
                bill_to_company = ?,
                bill_to_email = ?,
                bill_to_phone = ?,
                bill_to_address = ?
             WHERE invoice_id = ?`,
            [
                customer_id,
                quotation_id || null,
                invoice_date,
                due_date || null,
                subtotal,
                tax,
                taxAmount,
                totalAmount,
                received,
                payment_mode || null,
                notes || null,
                billToName,
                billToCompany,
                billToEmail,
                billToPhone,
                billToAddress,
                id
            ]
        );

        // REPLACE INVOICE ITEMS
        await connection.query(
            "DELETE FROM invoice_items WHERE invoice_id = ?",
            [id]
        );

        for (const item of items) {
            const quantity = Number(item.quantity);
            const unitPrice = Number(item.unit_price);
            const amount = quantity * unitPrice;

            await connection.query(
                `INSERT INTO invoice_items
                (invoice_id, item_name, description, quantity, unit_price, amount)
                VALUES (?, ?, ?, ?, ?, ?)`,
                [
                    id,
                    item.item_name,
                    item.description || null,
                    quantity,
                    unitPrice,
                    amount
                ]
            );
        }

        await connection.commit();

        res.json({
            success: true,
            message: "Invoice updated successfully",
            invoice_id: Number(id),
            subtotal,
            tax_amount: taxAmount,
            total_amount: totalAmount,
            payment_received: received,
            balance_due: totalAmount - received,
            bill_to: {
                name: billToName,
                company: billToCompany,
                email: billToEmail,
                phone: billToPhone,
                address: billToAddress
            }
        });

    } catch (error) {
        if (connection) await connection.rollback();

        console.error("Update invoice error:", error.message);

        res.status(500).json({
            success: false,
            message: "Could not update invoice"
        });

    } finally {
        if (connection) connection.release();
    }
});


// UPDATE INVOICE PAYMENT
router.patch("/:id/payment", authenticate, async (req, res) => {
    try {
        const { id } = req.params;
        const { payment_received, payment_mode } = req.body;

        if (
            payment_received === undefined ||
            !Number.isFinite(Number(payment_received)) ||
            Number(payment_received) < 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid payment amount"
            });
        }

        const [invoices] = await db.query(
            "SELECT total_amount FROM invoices WHERE invoice_id = ?",
            [id]
        );

        if (invoices.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Invoice not found"
            });
        }

        const totalAmount = Number(invoices[0].total_amount);
        const received = Number(payment_received);

        if (received > totalAmount) {
            return res.status(400).json({
                success: false,
                message: "Payment cannot exceed invoice total"
            });
        }

        await db.query(
            `UPDATE invoices
             SET payment_received = ?, payment_mode = ?
             WHERE invoice_id = ?`,
            [received, payment_mode || null, id]
        );

        const balanceDue = totalAmount - received;

        let paymentStatus = "Unpaid";

        if (received === totalAmount) {
            paymentStatus = "Paid";
        } else if (received > 0) {
            paymentStatus = "Partially Paid";
        }

        res.json({
            success: true,
            message: "Invoice payment updated successfully",
            invoice_id: Number(id),
            total_amount: totalAmount,
            payment_received: received,
            balance_due: balanceDue,
            payment_status: paymentStatus
        });

    } catch (error) {
        console.error("Update payment error:", error.message);

        res.status(500).json({
            success: false,
            message: "Could not update invoice payment"
        });
    }
});


// UPDATE INVOICE STATUS
router.patch("/:id/status", authenticate, async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        const allowedStatuses = ["Draft", "Issued", "Cancelled"];

        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid status. Use Draft, Issued or Cancelled"
            });
        }

        const [result] = await db.query(
            "UPDATE invoices SET status = ? WHERE invoice_id = ?",
            [status, id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Invoice not found"
            });
        }

        res.json({
            success: true,
            message: "Invoice status updated successfully",
            invoice_id: Number(id),
            status
        });

    } catch (error) {
        console.error("Update invoice status error:", error.message);

        res.status(500).json({
            success: false,
            message: "Could not update invoice status"
        });
    }
});


// DELETE INVOICE
router.delete("/:id", authenticate, async (req, res) => {
    try {
        const { id } = req.params;

        const [result] = await db.query(
            "DELETE FROM invoices WHERE invoice_id = ?",
            [id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Invoice not found"
            });
        }

        res.json({
            success: true,
            message: "Invoice deleted successfully",
            invoice_id: Number(id)
        });

    } catch (error) {
        console.error("Delete invoice error:", error.message);

        res.status(500).json({
            success: false,
            message: "Could not delete invoice"
        });
    }
});


// DOWNLOAD INVOICE PDF
router.get("/:id/pdf", authenticate, async (req, res) => {
    try {
        const { id } = req.params;

        const [[invoice]] = await db.query(`
            SELECT
                i.*,
                c.customer_name,
                c.company_name,
                c.email,
                c.phone,
                c.address,
                u.full_name AS created_by_name
            FROM invoices i
            JOIN customers c
                ON i.customer_id = c.customer_id
            JOIN users u
                ON i.created_by = u.user_id
            WHERE i.invoice_id = ?
        `, [id]);

        if (!invoice) {
            return res.status(404).json({
                success: false,
                message: "Invoice not found"
            });
        }

        // USE SAVED BILL TO DETAILS
        // FALL BACK TO CUSTOMER DETAILS FOR OLDER INVOICES
        invoice.bill_to_name =
            invoice.bill_to_name ?? invoice.customer_name;

        invoice.bill_to_company =
            invoice.bill_to_company ?? invoice.company_name;

        invoice.bill_to_email =
            invoice.bill_to_email ?? invoice.email;

        invoice.bill_to_phone =
            invoice.bill_to_phone ?? invoice.phone;

        invoice.bill_to_address =
            invoice.bill_to_address ?? invoice.address;

        const [items] = await db.query(
            `SELECT item_name, description, quantity, unit_price, amount
             FROM invoice_items
             WHERE invoice_id = ?`,
            [id]
        );

        const doc = new PDFDocument({
            size: "A4",
            margin: 50
        });

        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
            "Content-Disposition",
            `attachment; filename="${invoice.invoice_number}.pdf"`
        );

        doc.pipe(res);

        // COMPANY LOGO
        doc.image(logoPath, 50, 35, {
            fit: [100, 65]
        });

        // COMPANY INFORMATION
        doc.fontSize(20)
            .font("Helvetica-Bold")
            .text("WEBEDGE SOLUTIONS", 170, 38);

        doc.fontSize(9)
            .font("Helvetica")
            .text("Website Development & Digital Solutions", 170, 65)
            .text("Langford Road, Bengaluru, Karnataka - 560025", 170, 80)
            .text("9110430497 | webedgesolutions25@gmail.com", 170, 95);

        // DIVIDER
        doc.moveTo(50, 125)
            .lineTo(545, 125)
            .stroke();

        // INVOICE TITLE
        doc.fontSize(22)
            .font("Helvetica-Bold")
            .text("INVOICE", 50, 155, { align: "left" });

        doc.moveDown(1);

        // INVOICE DETAILS
        doc.fontSize(10)
            .font("Helvetica")
            .text(`Invoice No: ${invoice.invoice_number}`)
            .text(`Invoice Date: ${new Date(invoice.invoice_date).toLocaleDateString("en-IN")}`)
            .text(`Due Date: ${
                invoice.due_date
                    ? new Date(invoice.due_date).toLocaleDateString("en-IN")
                    : "Not specified"
            }`)
            .text(`Status: ${invoice.status}`);

        doc.moveDown();

        // BILL TO DETAILS
        doc.fontSize(12)
            .font("Helvetica-Bold")
            .text("Bill To");

        doc.fontSize(10)
            .font("Helvetica")
            .text(invoice.bill_to_name || "")
            .text(invoice.bill_to_company || "")
            .text(invoice.bill_to_email || "")
            .text(invoice.bill_to_phone || "")
            .text(invoice.bill_to_address || "");

        doc.moveDown();

        // ITEMS TABLE
        doc.fontSize(12)
            .font("Helvetica-Bold")
            .text("Invoice Items");

        doc.moveDown();

        const columns = {
            item: 50,
            qty: 300,
            price: 360,
            amount: 455
        };

        const drawHeader = (y) => {
            doc.font("Helvetica-Bold").fontSize(9);

            doc.text("Description", columns.item, y, { width: 230 });
            doc.text("Qty", columns.qty, y);
            doc.text("Unit Price", columns.price, y);
            doc.text("Total", columns.amount, y);

            doc.moveTo(50, y + 18)
                .lineTo(545, y + 18)
                .stroke();
        };

        let y = doc.y;

        drawHeader(y);
        y += 28;

        for (const item of items) {
            if (y > 690) {
                doc.addPage();
                y = 50;
                drawHeader(y);
                y += 28;
            }

            doc.font("Helvetica").fontSize(9);

            doc.text(item.item_name, columns.item, y, { width: 230 });
            doc.text(String(item.quantity), columns.qty, y);
            doc.text(
                Number(item.unit_price).toFixed(2),
                columns.price,
                y
            );
            doc.text(
                Number(item.amount).toFixed(2),
                columns.amount,
                y
            );

            y += 22;

            if (item.description) {
                doc.fontSize(8)
                    .fillColor("gray")
                    .text(item.description, columns.item, y, {
                        width: 230
                    });

                y = doc.y + 5;
                doc.fillColor("black");
            }
        }

        // FINANCIAL SUMMARY
        y = Math.max(y + 20, doc.y + 20);

        if (y > 680) {
            doc.addPage();
            y = 50;
        }

        doc.moveTo(340, y)
            .lineTo(545, y)
            .stroke();

        y += 15;

        const subtotal = Number(invoice.subtotal);
        const taxAmount = Number(invoice.tax_amount);
        const total = Number(invoice.total_amount);
        const received = Number(invoice.payment_received);
        const balance = total - received;

        doc.font("Helvetica").fontSize(10);

        doc.text(`Subtotal: INR ${subtotal.toFixed(2)}`, 340, y, {
            width: 205,
            align: "right"
        });

        y += 20;

        doc.text(
            `Tax (${Number(invoice.tax_rate)}%): INR ${taxAmount.toFixed(2)}`,
            340,
            y,
            { width: 205, align: "right" }
        );

        y += 25;

        doc.font("Helvetica-Bold").fontSize(12);

        doc.text(`Total: INR ${total.toFixed(2)}`, 340, y, {
            width: 205,
            align: "right"
        });

        y += 25;

        doc.font("Helvetica").fontSize(10);

        doc.text(`Payment Received: INR ${received.toFixed(2)}`, 340, y, {
            width: 205,
            align: "right"
        });

        y += 20;

        doc.font("Helvetica-Bold");

        doc.text(`Balance Due: INR ${balance.toFixed(2)}`, 340, y, {
            width: 205,
            align: "right"
        });

        // PAYMENT DETAILS
        y += 45;

        if (y > 720) {
            doc.addPage();
            y = 50;
        }

        doc.font("Helvetica-Bold").fontSize(11)
            .text("Payment Details", 50, y);

        y += 20;

        doc.font("Helvetica").fontSize(10)
            .text(`Payment Mode: ${invoice.payment_mode || "Not specified"}`, 50, y)
            .text(
                `Payment Status: ${
                    received === total
                        ? "Paid"
                        : received > 0
                            ? "Partially Paid"
                            : "Unpaid"
                }`,
                50,
                y + 15
            );

        // NOTES
        if (invoice.notes) {
            y += 50;

            if (y > 720) {
                doc.addPage();
                y = 50;
            }

            doc.font("Helvetica-Bold").fontSize(11)
                .text("Notes", 50, y);

            doc.font("Helvetica").fontSize(10)
                .text(invoice.notes, 50, y + 18, {
                    width: 495
                });
        }

        // SIGNATORY
        doc.font("Helvetica-Bold").fontSize(10)
            .text("WEBEDGE SOLUTIONS", 350, 745, {
                width: 195,
                align: "right"
            });

        doc.font("Helvetica").fontSize(9)
            .text("Authorized Signatory", 350, 760, {
                width: 195,
                align: "right"
            });

        doc.end();

    } catch (error) {
        console.error("Generate invoice PDF error:", error.message);

        if (!res.headersSent) {
            res.status(500).json({
                success: false,
                message: "Could not generate invoice PDF"
            });
        } else {
            res.destroy(error);
        }
    }
});


module.exports = router;
