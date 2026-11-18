const express = require("express");
const db = require("./db");
const authenticate = require("./authMiddleware");
const PDFDocument = require("pdfkit");
const fs = require("fs");
const path = require("path");

const router = express.Router();

// ======================================================
// COMPANY INFORMATION
// ======================================================

const COMPANY = {
    name: "WebEdge Solutions",
    services: "Website Development • SEO • SMM • GMB • Website Maintenance",
    website: "webedge-solution.com",
    email1: "webedgesolutions25@gmail.com",
    email2: "info@webedge-solutions.com",
    phone: "9110430497",
    address: "Langford Road, Bengaluru – 560027"
};

// ======================================================
// DEFAULT QUOTATION CONTENT
// ======================================================

const INCLUDED_FREE = [
    "Basic consultation and requirement planning",
    "Website sitemap / structure planning",
    "Initial UI layout planning",
    "Responsive adaptation for mobile and tablet",
    "Basic on-page SEO setup",
    "WhatsApp / call / social media integration",
    "Contact form integration",
    "Basic Google Maps integration",
    "Browser and device testing",
    "Basic performance optimization",
    "Deployment and launch assistance",
    "One-time admin training",
    "Two rounds of minor revisions"
];

const EXTERNAL_COSTS = [
    {
        item: "Web hosting / server",
        cost_bearer: "Client",
        detail: "Hosting and server charges as per provider"
    },
    {
        item: "Payment gateway charges",
        cost_bearer: "Client",
        detail: "Transaction and processing charges"
    },
    {
        item: "SMS / WhatsApp paid services",
        cost_bearer: "Client",
        detail: "Only if paid messaging services are selected"
    },
    {
        item: "Premium third-party services",
        cost_bearer: "Client",
        detail: "Only if specifically requested"
    }
];

const TERMS = [
    "Development starts after receipt of the advance payment and all required content and access details.",
    "The client is responsible for the accuracy and legality of supplied content, images, and policies.",
    "Hosting, server, payment gateway, and third-party service costs are excluded from the development fee.",
    "Major new features or changes outside the agreed scope will be quoted separately.",
    "Minor revisions are limited to two rounds.",
    "Final handover and deployment will take place after full payment.",
    "No maintenance charges apply for the first two months after completion and handover. Changes requested from the third month onward will be charged separately."
];

const DEFAULT_DOCUMENT_DATA = {
    quotation_title: "Custom E-Commerce Website Development",

    project_overview:
        "WebEdge Solutions proposes to design and develop a premium custom e-commerce website for the client's fashion label / resort wear lifestyle brand. The solution will include a customer-facing online store and the required e-commerce functionality for managing products, categories, customers and orders.",

    prepared_by: "WebEdge Solutions",

    free_services: INCLUDED_FREE,

    product_content_setup:
        "Initial product/content entry can be supported as part of the project setup, provided the client supplies the final product names, images, prices, descriptions, variants and other required information in an organized format. Bulk or extensive product entry beyond the agreed initial setup may be quoted separately.",

    payment_shipping: [
        "Payment gateway integration will be implemented using the gateway selected by the client.",
        "COD can be enabled if required.",
        "Shipping charges and delivery rules will be configured according to the client's requirements.",
        "Payment gateway account creation, KYC/approval and required credentials will be handled/provided by the client.",
        "Payment gateway transaction charges and courier/shipping charges are payable by the client."
    ],

    external_costs: EXTERNAL_COSTS,

    timeline:
        "Estimated completion: 2–3 weeks from advance payment and receipt of all required content, credentials and approvals. Timeline may vary depending on feedback and third-party service readiness.",

    payment_terms: [
        {
            label: "Advance payment",
            percentage: 50,
            description: "To start the project."
        },
        {
            label: "Balance payment",
            percentage: 50,
            description: "After completion of the website and before final handover."
        }
    ],

    maintenance_support:
        "No maintenance charges for the first 2 months after website completion and handover. From the 3rd month onwards, website changes, modifications, additions or new requirements will be charged separately based on the work involved.",

    terms_conditions: TERMS,

    acceptance_text:
        "By approving this quotation, the client confirms acceptance of the scope, development fee, timeline and payment terms mentioned above.",

    client_signature: {
        name: "",
        company: ""
    },

    company_signature: {
        name: "Shareeba Firdose",
        designation: "Authorized Representative"
    }
};

// ======================================================
// DOCUMENT DATA NORMALIZATION
// ======================================================

function normalizeDocumentData(value) {
    let parsed = value;

    if (typeof parsed === "string") {
        try {
            parsed = JSON.parse(parsed);
        } catch {
            parsed = {};
        }
    }

    if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed)
    ) {
        parsed = {};
    }

    const data = {
        ...DEFAULT_DOCUMENT_DATA,
        ...parsed
    };

    const arrayFields = [
        "free_services",
        "payment_shipping",
        "external_costs",
        "payment_terms",
        "terms_conditions"
    ];

    for (const field of arrayFields) {
        if (!Array.isArray(data[field])) {
            data[field] = DEFAULT_DOCUMENT_DATA[field];
        }
    }

    data.client_signature = {
        ...DEFAULT_DOCUMENT_DATA.client_signature,
        ...(data.client_signature &&
        typeof data.client_signature === "object" &&
        !Array.isArray(data.client_signature)
            ? data.client_signature
            : {})
    };

    data.company_signature = {
        ...DEFAULT_DOCUMENT_DATA.company_signature,
        ...(data.company_signature &&
        typeof data.company_signature === "object" &&
        !Array.isArray(data.company_signature)
            ? data.company_signature
            : {})
    };

    return data;
}

// ======================================================
// COMMON HELPERS
// ======================================================

function formatDate(value) {
    if (!value) return "Not specified";

    const dateString = String(value);
    let date;

    if (/^\d{4}-\d{2}-\d{2}/.test(dateString)) {
        date = new Date(`${dateString.slice(0, 10)}T00:00:00`);
    } else {
        date = new Date(value);
    }

    if (Number.isNaN(date.getTime())) {
        return "Not specified";
    }

    return date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "long",
        year: "numeric"
    });
}

function formatMoney(value) {
    return `INR ${Number(value || 0).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    })}`;
}

function normalizeFeatures(features) {
    if (!Array.isArray(features)) {
        return null;
    }

    const result = [];

    for (const feature of features) {
        const name = String(
            typeof feature === "string"
                ? feature
                : feature.feature_name || ""
        ).trim();

        if (!name || name.length > 500) {
            return null;
        }

        if (
            !result.some(
                item => item.toLowerCase() === name.toLowerCase()
            )
        ) {
            result.push(name);
        }
    }

    return result;
}

function validateQuotationData(body) {
    const {
        customer_id,
        quotation_date,
        package_name,
        development_fee,
        tax_rate = 0
    } = body;

    if (
        !customer_id ||
        !quotation_date ||
        !package_name ||
        !String(package_name).trim() ||
        development_fee === undefined ||
        development_fee === null ||
        String(development_fee).trim() === ""
    ) {
        return "Customer, quotation date, package name, and development fee are required.";
    }

    const fee = Number(development_fee);
    const tax = Number(tax_rate);

    if (!Number.isFinite(fee) || fee < 0) {
        return "Development fee must be a valid non-negative amount.";
    }

    if (!Number.isFinite(tax) || tax < 0 || tax > 100) {
        return "Tax rate must be between 0 and 100.";
    }

    if (
        body.included_features !== undefined &&
        !Array.isArray(body.included_features)
    ) {
        return "Included features must be provided as a list.";
    }

    if (body.included_features !== undefined) {
        const features = normalizeFeatures(body.included_features);

        if (features === null) {
            return "Every included feature must have a valid description of up to 500 characters.";
        }
    }

    return null;
}

// ======================================================
// CREATE QUOTATION
// ======================================================

router.post("/", authenticate, async (req, res) => {
    let connection;
    let transactionStarted = false;

    try {
        const validationError = validateQuotationData(req.body);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        connection = await db.getConnection();

        const {
            customer_id,
            quotation_date,
            valid_until,
            tax_rate = 0,
            notes,
            package_name,
            development_fee,
            included_features = [],
            document_data
        } = req.body;

        const fee = Number(development_fee);
        const tax = Number(tax_rate);
        const features = normalizeFeatures(included_features);
        const documentData = normalizeDocumentData(document_data);

        if (valid_until && valid_until < quotation_date) {
            return res.status(400).json({
                success: false,
                message: "Validity date cannot be before the quotation date."
            });
        }

        const subtotal = Number(fee.toFixed(2));
        const tax_amount = Number((subtotal * tax / 100).toFixed(2));
        const total_amount = Number((subtotal + tax_amount).toFixed(2));

        const quotation_number = `QUO-${Date.now()}`;

        await connection.beginTransaction();
        transactionStarted = true;

        const [quotationResult] = await connection.query(
            `INSERT INTO quotations
            (
                quotation_number,
                customer_id,
                created_by,
                quotation_date,
                valid_until,
                subtotal,
                tax_rate,
                tax_amount,
                total_amount,
                notes,
                document_data
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                quotation_number,
                customer_id,
                req.user.user_id,
                quotation_date,
                valid_until || null,
                subtotal,
                tax,
                tax_amount,
                total_amount,
                notes || null,
                JSON.stringify(documentData)
            ]
        );

        const quotation_id = quotationResult.insertId;

        await connection.query(
            `INSERT INTO quotation_items
            (
                quotation_id,
                item_name,
                description,
                quantity,
                unit_price,
                amount
            )
            VALUES (?, ?, ?, ?, ?, ?)`,
            [
                quotation_id,
                String(package_name).trim(),
                "Complete project development package",
                1,
                subtotal,
                subtotal
            ]
        );

        for (let i = 0; i < features.length; i++) {
            await connection.query(
                `INSERT INTO quotation_features
                (
                    quotation_id,
                    feature_name,
                    status,
                    display_order
                )
                VALUES (?, ?, ?, ?)`,
                [
                    quotation_id,
                    features[i],
                    "Included",
                    i + 1
                ]
            );
        }

        await connection.commit();
        transactionStarted = false;

        return res.status(201).json({
            success: true,
            message: "Quotation created successfully",
            quotation_id,
            quotation_number,
            subtotal,
            tax_rate: tax,
            tax_amount,
            total_amount
        });

    } catch (error) {
        if (connection && transactionStarted) {
            await connection.rollback();
        }

        console.error("Create quotation error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Could not create quotation"
        });

    } finally {
        if (connection) connection.release();
    }
});

// ======================================================
// GET ALL QUOTATIONS
// ======================================================

router.get("/", authenticate, async (req, res) => {
    try {
        const [quotations] = await db.query(`
            SELECT
                q.quotation_id,
                q.quotation_number,
                q.quotation_date,
                q.valid_until,
                q.status,
                q.subtotal,
                q.tax_rate,
                q.tax_amount,
                q.total_amount,
                c.customer_name,
                c.company_name
            FROM quotations q
            JOIN customers c
                ON q.customer_id = c.customer_id
            ORDER BY q.quotation_id DESC
        `);

        return res.json({
            success: true,
            data: quotations
        });

    } catch (error) {
        console.error("Get quotations error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Could not fetch quotations"
        });
    }
});

// ======================================================
// GET QUOTATION BY ID
// ======================================================

router.get("/:id", authenticate, async (req, res) => {
    try {
        const { id } = req.params;

        const [quotations] = await db.query(
            `SELECT
                q.*,
                c.customer_name,
                c.company_name,
                c.email AS customer_email,
                c.phone AS customer_phone,
                c.address AS customer_address,
                u.full_name AS created_by_name
             FROM quotations q
             JOIN customers c
                ON q.customer_id = c.customer_id
             JOIN users u
                ON q.created_by = u.user_id
             WHERE q.quotation_id = ?`,
            [id]
        );

        if (quotations.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Quotation not found"
            });
        }

        const [items] = await db.query(
            `SELECT
                item_id,
                item_name,
                description,
                quantity,
                unit_price,
                amount
             FROM quotation_items
             WHERE quotation_id = ?
             ORDER BY item_id ASC`,
            [id]
        );

        const [included_features] = await db.query(
            `SELECT
                feature_id,
                feature_name,
                status,
                display_order
             FROM quotation_features
             WHERE quotation_id = ?
             ORDER BY display_order ASC, feature_id ASC`,
            [id]
        );

        return res.json({
            success: true,
            data: {
                ...quotations[0],
                document_data: normalizeDocumentData(
                    quotations[0].document_data
                ),
                items,
                included_features
            }
        });

    } catch (error) {
        console.error("Get quotation error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Could not fetch quotation"
        });
    }
});

// ======================================================
// UPDATE QUOTATION
// ======================================================

router.put("/:id", authenticate, async (req, res) => {
    let connection;
    let transactionStarted = false;

    try {
        const { id } = req.params;

        connection = await db.getConnection();

        const body = req.body;

        const oldItems = Array.isArray(body.items)
            ? body.items
            : [];

        const packageName = body.package_name
            || (oldItems[0] && oldItems[0].item_name);

        let developmentFee = body.development_fee;

        if (
            developmentFee === undefined &&
            oldItems.length > 0
        ) {
            developmentFee = oldItems.reduce(
                (sum, item) =>
                    sum +
                    Number(item.quantity || 0) *
                    Number(item.unit_price || 0),
                0
            );
        }

        const updateBody = {
            ...body,
            package_name: packageName,
            development_fee: developmentFee
        };

        const validationError = validateQuotationData(updateBody);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        const {
            customer_id,
            quotation_date,
            valid_until,
            tax_rate = 0,
            notes
        } = body;

        const tax = Number(tax_rate);
        const fee = Number(developmentFee);

        if (valid_until && valid_until < quotation_date) {
            return res.status(400).json({
                success: false,
                message: "Validity date cannot be before the quotation date."
            });
        }

        const subtotal = Number(fee.toFixed(2));
        const tax_amount = Number((subtotal * tax / 100).toFixed(2));
        const total_amount = Number((subtotal + tax_amount).toFixed(2));

        const hasDocumentData = Object.prototype.hasOwnProperty.call(
            body,
            "document_data"
        );

        const documentDataValue = hasDocumentData
            ? JSON.stringify(normalizeDocumentData(body.document_data))
            : null;

        await connection.beginTransaction();
        transactionStarted = true;

        const [existing] = await connection.query(
            `SELECT quotation_id
             FROM quotations
             WHERE quotation_id = ?`,
            [id]
        );

        if (existing.length === 0) {
            await connection.rollback();
            transactionStarted = false;

            return res.status(404).json({
                success: false,
                message: "Quotation not found"
            });
        }

        await connection.query(
            `UPDATE quotations
             SET
                customer_id = ?,
                quotation_date = ?,
                valid_until = ?,
                subtotal = ?,
                tax_rate = ?,
                tax_amount = ?,
                total_amount = ?,
                notes = ?,
                document_data = COALESCE(?, document_data)
             WHERE quotation_id = ?`,
            [
                customer_id,
                quotation_date,
                valid_until || null,
                subtotal,
                tax,
                tax_amount,
                total_amount,
                notes || null,
                documentDataValue,
                id
            ]
        );

        await connection.query(
            `DELETE FROM quotation_items
             WHERE quotation_id = ?`,
            [id]
        );

        await connection.query(
            `INSERT INTO quotation_items
            (
                quotation_id,
                item_name,
                description,
                quantity,
                unit_price,
                amount
            )
            VALUES (?, ?, ?, ?, ?, ?)`,
            [
                id,
                String(packageName).trim(),
                "Complete project development package",
                1,
                subtotal,
                subtotal
            ]
        );

        if (Object.prototype.hasOwnProperty.call(
            body,
            "included_features"
        )) {
            const features = normalizeFeatures(body.included_features);

            if (features === null) {
                throw new Error("Invalid included features");
            }

            await connection.query(
                `DELETE FROM quotation_features
                 WHERE quotation_id = ?`,
                [id]
            );

            for (let i = 0; i < features.length; i++) {
                await connection.query(
                    `INSERT INTO quotation_features
                    (
                        quotation_id,
                        feature_name,
                        status,
                        display_order
                    )
                    VALUES (?, ?, ?, ?)`,
                    [
                        id,
                        features[i],
                        "Included",
                        i + 1
                    ]
                );
            }
        }

        await connection.commit();
        transactionStarted = false;

        return res.json({
            success: true,
            message: "Quotation updated successfully",
            quotation_id: Number(id),
            subtotal,
            tax_rate: tax,
            tax_amount,
            total_amount
        });

    } catch (error) {
        if (connection && transactionStarted) {
            await connection.rollback();
        }

        console.error("Update quotation error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Could not update quotation"
        });

    } finally {
        if (connection) connection.release();
    }
});

// ======================================================
// UPDATE QUOTATION STATUS
// ======================================================

router.patch("/:id/status", authenticate, async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        const allowedStatuses = [
            "Draft",
            "Sent",
            "Accepted",
            "Rejected",
            "Expired"
        ];

        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid quotation status"
            });
        }

        const [result] = await db.query(
            `UPDATE quotations
             SET status = ?
             WHERE quotation_id = ?`,
            [status, id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Quotation not found"
            });
        }

        return res.json({
            success: true,
            message: "Quotation status updated successfully",
            quotation_id: Number(id),
            status
        });

    } catch (error) {
        console.error("Update quotation status error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Could not update quotation status"
        });
    }
});

// ======================================================
// DELETE QUOTATION
// ======================================================

router.delete("/:id", authenticate, async (req, res) => {
    let connection;
    let transactionStarted = false;

    try {
        const { id } = req.params;

        connection = await db.getConnection();

        await connection.beginTransaction();
        transactionStarted = true;

        const [existing] = await connection.query(
            `SELECT quotation_id
             FROM quotations
             WHERE quotation_id = ?`,
            [id]
        );

        if (existing.length === 0) {
            await connection.rollback();
            transactionStarted = false;

            return res.status(404).json({
                success: false,
                message: "Quotation not found"
            });
        }

        await connection.query(
            `DELETE FROM quotation_features
             WHERE quotation_id = ?`,
            [id]
        );

        await connection.query(
            `DELETE FROM quotation_items
             WHERE quotation_id = ?`,
            [id]
        );

        await connection.query(
            `DELETE FROM quotations
             WHERE quotation_id = ?`,
            [id]
        );

        await connection.commit();
        transactionStarted = false;

        return res.json({
            success: true,
            message: "Quotation deleted successfully",
            quotation_id: Number(id)
        });

    } catch (error) {
        if (connection && transactionStarted) {
            await connection.rollback();
        }

        console.error("Delete quotation error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Could not delete quotation"
        });

    } finally {
        if (connection) connection.release();
    }
});

// ======================================================
// DASHBOARD STATISTICS
// ======================================================

router.get("/dashboard/stats", authenticate, async (req, res) => {
    try {
        const [[customerStats]] = await db.query(
            `SELECT COUNT(*) AS total_customers
             FROM customers`
        );

        const [[quotationStats]] = await db.query(`
            SELECT
                COUNT(*) AS total_quotations,
                COALESCE(SUM(total_amount), 0)
                    AS total_quotation_value,
                SUM(CASE WHEN status = 'Draft'
                    THEN 1 ELSE 0 END) AS draft_quotations,
                SUM(CASE WHEN status = 'Sent'
                    THEN 1 ELSE 0 END) AS sent_quotations,
                SUM(CASE WHEN status = 'Accepted'
                    THEN 1 ELSE 0 END) AS accepted_quotations,
                SUM(CASE WHEN status = 'Rejected'
                    THEN 1 ELSE 0 END) AS rejected_quotations
            FROM quotations
        `);

        const [recentQuotations] = await db.query(`
            SELECT
                q.quotation_id,
                q.quotation_number,
                q.quotation_date,
                q.status,
                q.total_amount,
                c.customer_name
            FROM quotations q
            JOIN customers c
                ON q.customer_id = c.customer_id
            ORDER BY q.created_at DESC
            LIMIT 5
        `);

        return res.json({
            success: true,
            dashboard: {
                total_customers: customerStats.total_customers,
                total_quotations: quotationStats.total_quotations,
                total_quotation_value:
                    quotationStats.total_quotation_value,
                draft_quotations:
                    quotationStats.draft_quotations || 0,
                sent_quotations:
                    quotationStats.sent_quotations || 0,
                accepted_quotations:
                    quotationStats.accepted_quotations || 0,
                rejected_quotations:
                    quotationStats.rejected_quotations || 0,
                recent_quotations: recentQuotations
            }
        });

    } catch (error) {
        console.error("Dashboard stats error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Could not fetch dashboard statistics"
        });
    }
});

// ======================================================
// PDF HELPERS
// ======================================================

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;

const LEFT = 42;
const RIGHT = 553;
const CONTENT_WIDTH = RIGHT - LEFT;
const BOTTOM = 780;

function drawPageFrame(doc) {
    doc.save();

    doc.lineWidth(0.8)
        .strokeColor("#283445")
        .rect(24, 24, PAGE_WIDTH - 48, PAGE_HEIGHT - 48)
        .stroke();

    doc.restore();
    doc.y = 43;
}

function addPdfPage(doc) {
    doc.addPage({
        size: "A4",
        margin: 42
    });

    drawPageFrame(doc);
}

// ======================================================
// FINAL PAGE FOOTER
// ======================================================

function drawLastPageFooter(doc) {
    const footerY = doc.y + 3;

    doc.save();

    doc.font("Helvetica")
        .fontSize(7.5)
        .fillColor("#555555")
        .text(
            `${COMPANY.name} | ${COMPANY.services}`,
            LEFT,
            footerY,
            {
                width: CONTENT_WIDTH,
                align: "center",
                lineBreak: false
            }
        );

    doc.restore();

    doc.y = footerY + 12;
}

function ensurePdfSpace(doc, requiredHeight) {
    if (doc.y + requiredHeight > BOTTOM) {
        addPdfPage(doc);
    }
}

function drawSectionHeading(doc, title) {
    ensurePdfSpace(doc, 29);

    const y = doc.y;

    doc.rect(LEFT, y, CONTENT_WIDTH, 19)
        .fill("#E9EEF4");

    doc.font("Helvetica-Bold")
        .fontSize(9)
        .fillColor("#202B3C")
        .text(title, LEFT + 7, y + 4, {
            width: CONTENT_WIDTH - 14
        });

    doc.y = y + 24;
}

function drawParagraph(doc, text, fontSize = 8.5) {
    if (!text) return;

    const content = String(text);

    doc.font("Helvetica")
        .fontSize(fontSize)
        .fillColor("#222222");

    const height = doc.heightOfString(content, {
        width: CONTENT_WIDTH,
        lineGap: 1
    });

    ensurePdfSpace(doc, height + 6);

    doc.text(content, LEFT, doc.y, {
        width: CONTENT_WIDTH,
        lineGap: 1,
        align: "left"
    });

    doc.moveDown(0.25);
}

function drawBulletList(doc, entries = []) {
    for (const entry of entries) {
        const text = `•  ${String(entry)}`;

        doc.font("Helvetica")
            .fontSize(8)
            .fillColor("#222222");

        const height = doc.heightOfString(text, {
            width: CONTENT_WIDTH - 10,
            lineGap: 0
        });

        ensurePdfSpace(doc, height + 4);

        doc.text(text, LEFT + 5, doc.y, {
            width: CONTENT_WIDTH - 10,
            lineGap: 0
        });

        doc.moveDown(0.12);
    }

    doc.moveDown(0.15);
}

// ======================================================
// TABLE HEIGHT CALCULATION
// ======================================================

function calculatePdfTableHeight(doc, columns, rows, fontSize = 8) {
    let totalHeight = 19;

    for (const row of rows) {
        const cellValues = columns.map(column =>
            String(row[column.key] ?? "")
        );

        let rowHeight = 17;

        cellValues.forEach((value, index) => {
            const column = columns[index];

            doc.font("Helvetica")
                .fontSize(fontSize);

            const cellHeight = doc.heightOfString(value, {
                width: column.width - 10,
                lineGap: 0
            });

            rowHeight = Math.max(rowHeight, cellHeight + 6);
        });

        totalHeight += rowHeight;
    }

    return totalHeight + 6;
}

// ======================================================
// PDF TABLE
// ======================================================

function drawPdfTable(doc, columns, rows, fontSize = 8) {
    const tableHeight = calculatePdfTableHeight(
        doc,
        columns,
        rows,
        fontSize
    );

    // Keep a complete table together when it can fit on one page.
    // Large tables are still allowed to continue onto another page.
    if (
        tableHeight <= BOTTOM - 43 &&
        doc.y + tableHeight > BOTTOM
    ) {
        addPdfPage(doc);
    }

    const drawHeader = () => {
        const headerY = doc.y;
        const headerHeight = 19;

        doc.rect(LEFT, headerY, CONTENT_WIDTH, headerHeight)
            .fill("#DDE6EF");

        let x = LEFT;

        for (const column of columns) {
            doc.font("Helvetica-Bold")
                .fontSize(8)
                .fillColor("#202B3C")
                .text(
                    column.title,
                    x + 5,
                    headerY + 5,
                    {
                        width: column.width - 10,
                        align: column.align || "left"
                    }
                );

            x += column.width;
        }

        doc.y = headerY + headerHeight;
    };

    drawHeader();

    for (const row of rows) {
        const cellValues = columns.map(column =>
            String(row[column.key] ?? "")
        );

        let rowHeight = 17;

        cellValues.forEach((value, index) => {
            const column = columns[index];

            doc.font("Helvetica")
                .fontSize(fontSize);

            const cellHeight = doc.heightOfString(value, {
                width: column.width - 10,
                lineGap: 0
            });

            rowHeight = Math.max(rowHeight, cellHeight + 6);
        });

        if (doc.y + rowHeight > BOTTOM) {
            addPdfPage(doc);
            drawHeader();
        }

        const rowY = doc.y;
        let x = LEFT;

        columns.forEach((column, index) => {
            doc.rect(x, rowY, column.width, rowHeight)
                .lineWidth(0.35)
                .strokeColor("#B7C1CC")
                .stroke();

            doc.font("Helvetica")
                .fontSize(fontSize)
                .fillColor("#222222")
                .text(
                    cellValues[index],
                    x + 5,
                    rowY + 3,
                    {
                        width: column.width - 10,
                        lineGap: 0,
                        align: column.align || "left"
                    }
                );

            x += column.width;
        });

        doc.y = rowY + rowHeight;
    }

    doc.moveDown(0.4);
}

// ======================================================
// ACCEPTANCE + SIGNATURE SPACE CHECK
// ======================================================

function ensureAcceptanceAndSignaturesFit(doc, acceptanceText) {
    doc.font("Helvetica")
        .fontSize(8);

    const paragraphHeight = doc.heightOfString(
        String(acceptanceText || ""),
        {
            width: CONTENT_WIDTH,
            lineGap: 1
        }
    );

    const headingHeight = 24;
    const paragraphSpacing = 7;
    const signatureBoxHeight = 85;
    const footerSpace = 15;

    const requiredHeight =
        headingHeight +
        paragraphHeight +
        paragraphSpacing +
        signatureBoxHeight +
        footerSpace;

    if (doc.y + requiredHeight > BOTTOM) {
        addPdfPage(doc);
    }
}

// ======================================================
// SIGNATURE BOXES
// ======================================================

function drawSignatureBoxes(doc, quotation, documentData) {
    const gap = 12;
    const boxWidth = (CONTENT_WIDTH - gap) / 2;
    const boxHeight = 85;

    const signatureY = doc.y + 3;

    const clientSignature = documentData.client_signature || {};
    const companySignature = documentData.company_signature || {};

    const clientName =
        clientSignature.name || quotation.customer_name;

    const clientCompany =
        clientSignature.company ||
        quotation.company_name ||
        "________________";

    doc.rect(LEFT, signatureY, boxWidth, boxHeight)
        .lineWidth(0.7)
        .strokeColor("#AAB4BF")
        .stroke();

    doc.font("Helvetica-Bold")
        .fontSize(8)
        .fillColor("#202B3C")
        .text(
            "CLIENT / AUTHORIZED PERSON",
            LEFT + 8,
            signatureY + 8,
            { width: boxWidth - 16 }
        );

    doc.font("Helvetica")
        .fontSize(8)
        .fillColor("#222222")
        .text(
            `Name: ${clientName}`,
            LEFT + 8,
            signatureY + 27,
            { width: boxWidth - 16 }
        );

    doc.text(
        `Company: ${clientCompany}`,
        LEFT + 8,
        signatureY + 43,
        { width: boxWidth - 16 }
    );

    doc.text(
        "Signature: ____________________",
        LEFT + 8,
        signatureY + 64,
        { width: boxWidth - 16 }
    );

    const rightBoxX = LEFT + boxWidth + gap;

    doc.rect(rightBoxX, signatureY, boxWidth, boxHeight)
        .lineWidth(0.7)
        .strokeColor("#AAB4BF")
        .stroke();

    doc.font("Helvetica-Bold")
        .fontSize(8)
        .fillColor("#202B3C")
        .text(
            "WEBEDGE SOLUTIONS",
            rightBoxX + 8,
            signatureY + 8,
            { width: boxWidth - 16 }
        );

    doc.font("Helvetica")
        .fontSize(8)
        .fillColor("#222222")
        .text(
            `Authorized Person: ${companySignature.name || "Shareeba Firdose"}`,
            rightBoxX + 8,
            signatureY + 27,
            { width: boxWidth - 16 }
        );

    doc.text(
        `Designation: ${companySignature.designation || "Authorized Representative"}`,
        rightBoxX + 8,
        signatureY + 43,
        { width: boxWidth - 16 }
    );

    doc.text(
        "Signature: ____________________",
        rightBoxX + 8,
        signatureY + 64,
        { width: boxWidth - 16 }
    );

    doc.y = signatureY + boxHeight + 7;
}

// ======================================================
// DOWNLOAD QUOTATION PDF
// ======================================================

router.get("/:id/pdf", authenticate, async (req, res) => {
    try {
        const { id } = req.params;

        const [[quotation]] = await db.query(
            `SELECT
                q.*,
                c.customer_name,
                c.company_name,
                c.email,
                c.phone,
                c.address,
                u.full_name AS created_by_name
             FROM quotations q
             JOIN customers c
                ON q.customer_id = c.customer_id
             JOIN users u
                ON q.created_by = u.user_id
             WHERE q.quotation_id = ?`,
            [id]
        );

        if (!quotation) {
            return res.status(404).json({
                success: false,
                message: "Quotation not found"
            });
        }

        const [items] = await db.query(
            `SELECT
                item_name,
                description,
                quantity,
                unit_price,
                amount
             FROM quotation_items
             WHERE quotation_id = ?
             ORDER BY item_id ASC`,
            [id]
        );

        const [features] = await db.query(
            `SELECT
                feature_name,
                status,
                display_order
             FROM quotation_features
             WHERE quotation_id = ?
             ORDER BY display_order ASC, feature_id ASC`,
            [id]
        );

        const documentData = normalizeDocumentData(
            quotation.document_data
        );

        const packageItem = items[0] || {
            item_name: "Complete Custom E-Commerce Website",
            amount: quotation.subtotal
        };

        const packageName = packageItem.item_name;
        const developmentFee = Number(quotation.subtotal || 0);
        const totalAmount = Number(quotation.total_amount || 0);

        const doc = new PDFDocument({
            size: "A4",
            margin: 42,
            bufferPages: true
        });

        res.setHeader("Content-Type", "application/pdf");

        res.setHeader(
            "Content-Disposition",
            `attachment; filename="${quotation.quotation_number}.pdf"`
        );

        doc.pipe(res);

        drawPageFrame(doc);

        // --------------------------------------------------
        // COMPANY HEADER - FIRST PAGE ONLY
        // --------------------------------------------------

        const logoPath = path.join(
            __dirname,
            "assets",
            "company logo.png"
        );

        if (fs.existsSync(logoPath)) {
            try {
                doc.image(logoPath, LEFT, 39, {
                    fit: [70, 48]
                });
            } catch (logoError) {
                console.error(
                    "Quotation logo could not be loaded:",
                    logoError.message
                );
            }
        }

        doc.font("Helvetica-Bold")
            .fontSize(16)
            .fillColor("#202B3C")
            .text(COMPANY.name, 120, 38, {
                width: 425,
                align: "center",
                lineBreak: false
            });

        doc.font("Helvetica")
            .fontSize(8)
            .fillColor("#444444")
            .text(COMPANY.services, 120, 59, {
                width: 425,
                align: "center",
                lineBreak: false
            });

        doc.fontSize(8)
            .text(
                `${COMPANY.website} | ${COMPANY.email1} | ${COMPANY.email2}`,
                120,
                75,
                {
                    width: 425,
                    align: "center",
                    lineBreak: false
                }
            );

        doc.text(
            `${COMPANY.phone} | ${COMPANY.address}`,
            120,
            89,
            {
                width: 425,
                align: "center",
                lineBreak: false
            }
        );

        doc.moveTo(LEFT, 111)
            .lineTo(RIGHT, 111)
            .lineWidth(0.8)
            .strokeColor("#283445")
            .stroke();

        // --------------------------------------------------
        // QUOTATION TITLE AND DETAILS
        // --------------------------------------------------

        doc.font("Helvetica-Bold")
            .fontSize(22)
            .fillColor("#202B3C")
            .text("QUOTATION", LEFT, 127, {
                width: CONTENT_WIDTH,
                align: "center",
                lineBreak: false
            });

        doc.font("Helvetica-Bold")
            .fontSize(11)
            .fillColor("#333333")
            .text(
                documentData.quotation_title ||
                "Website Development",
                LEFT,
                158,
                {
                    width: CONTENT_WIDTH,
                    align: "center",
                    lineBreak: false
                }
            );

        doc.y = 185;

        const metaY = doc.y;

        doc.font("Helvetica-Bold")
            .fontSize(9)
            .fillColor("#222222")
            .text("Prepared For:", LEFT, metaY);

        doc.font("Helvetica")
            .text(
                quotation.customer_name +
                (quotation.company_name
                    ? ` – ${quotation.company_name}`
                    : ""),
                LEFT + 83,
                metaY
            );

        doc.font("Helvetica-Bold")
            .text("Prepared By:", LEFT, metaY + 17);

        doc.font("Helvetica")
            .text(
                documentData.prepared_by || COMPANY.name,
                LEFT + 83,
                metaY + 17
            );

        doc.font("Helvetica-Bold")
            .text("Date:", LEFT, metaY + 34);

        doc.font("Helvetica")
            .text(
                formatDate(quotation.quotation_date),
                LEFT + 83,
                metaY + 34
            );

        doc.font("Helvetica-Bold")
            .text("Quotation No:", 350, metaY);

        doc.font("Helvetica")
            .text(
                quotation.quotation_number,
                425,
                metaY,
                { width: 125 }
            );

        doc.font("Helvetica-Bold")
            .text("Valid Until:", 350, metaY + 17);

        doc.font("Helvetica")
            .text(
                formatDate(quotation.valid_until),
                425,
                metaY + 17,
                { width: 125 }
            );

        doc.y = metaY + 58;

        // --------------------------------------------------
        // PROJECT OVERVIEW
        // --------------------------------------------------

        drawSectionHeading(doc, "PROJECT OVERVIEW");

        drawParagraph(
            doc,
            documentData.project_overview
        );

        // --------------------------------------------------
        // INCLUDED FEATURES
        // --------------------------------------------------

        drawSectionHeading(doc, "INCLUDED FEATURES");

        if (features.length > 0) {
            drawPdfTable(
                doc,
                [
                    {
                        key: "feature_name",
                        title: "FEATURE",
                        width: 420
                    },
                    {
                        key: "status",
                        title: "STATUS",
                        width: 91,
                        align: "center"
                    }
                ],
                features.map(feature => ({
                    feature_name: feature.feature_name,
                    status: feature.status || "Included"
                })),
                7.5
            );
        } else {
            drawParagraph(
                doc,
                "No included features have been added to this quotation."
            );
        }

        // --------------------------------------------------
        // FREE INCLUDED SERVICES
        // --------------------------------------------------

        drawSectionHeading(
            doc,
            "WHAT IS PROVIDED FREE / INCLUDED"
        );

        drawBulletList(doc, documentData.free_services);

        // --------------------------------------------------
        // PRODUCT AND CONTENT SETUP
        // --------------------------------------------------

        drawSectionHeading(doc, "PRODUCT & CONTENT SETUP");

        drawParagraph(
            doc,
            documentData.product_content_setup
        );

        // --------------------------------------------------
        // PAYMENT AND SHIPPING
        // --------------------------------------------------

        drawSectionHeading(doc, "PAYMENT & SHIPPING");

        drawBulletList(doc, documentData.payment_shipping);

        // --------------------------------------------------
        // INVESTMENT
        // --------------------------------------------------

        drawSectionHeading(doc, "INVESTMENT");

        drawPdfTable(
            doc,
            [
                {
                    key: "package",
                    title: "PACKAGE",
                    width: 340
                },
                {
                    key: "fee",
                    title: "DEVELOPMENT FEE",
                    width: 171,
                    align: "right"
                }
            ],
            [
                {
                    package: packageName,
                    fee: formatMoney(developmentFee)
                }
            ]
        );

        if (Number(quotation.tax_amount) > 0) {
            drawParagraph(
                doc,
                `Tax (${Number(quotation.tax_rate).toFixed(2)}%): ${formatMoney(quotation.tax_amount)}`
            );
        }

        doc.font("Helvetica-Bold")
            .fontSize(10)
            .fillColor("#202B3C")
            .text(
                `TOTAL DEVELOPMENT COST: ${formatMoney(totalAmount)}`,
                LEFT,
                doc.y
            );

        doc.moveDown(0.6);

        // --------------------------------------------------
        // EXTERNAL COSTS
        // --------------------------------------------------

        const externalCostRows = documentData.external_costs.map(row => ({
            item: row.item || "",
            bearer: row.cost_bearer || "",
            detail: row.detail || ""
        }));

        const externalCostColumns = [
            {
                key: "item",
                title: "ITEM",
                width: 125
            },
            {
                key: "bearer",
                title: "COST BEARER",
                width: 90
            },
            {
                key: "detail",
                title: "DETAIL",
                width: 296
            }
        ];

        // IMPORTANT:
        // Reserve space for the heading AND the complete table.
        // This prevents the heading/header from being stranded
        // at the bottom of the previous page.
        if (externalCostRows.length > 0) {
            const externalTableHeight = calculatePdfTableHeight(
                doc,
                externalCostColumns,
                externalCostRows,
                7.5
            );

            ensurePdfSpace(
                doc,
                24 + externalTableHeight
            );
        }

        drawSectionHeading(
            doc,
            "EXTERNAL COSTS – PAID SEPARATELY BY CLIENT"
        );

        if (externalCostRows.length > 0) {
            drawPdfTable(
                doc,
                externalCostColumns,
                externalCostRows,
                7.5
            );
        }

        if (quotation.notes) {
            drawSectionHeading(doc, "ADDITIONAL NOTES");
            drawParagraph(doc, quotation.notes);
        }

        // --------------------------------------------------
        // TIMELINE
        // --------------------------------------------------

        drawSectionHeading(doc, "TIMELINE");

        drawParagraph(doc, documentData.timeline);

        // --------------------------------------------------
        // PAYMENT TERMS
        // --------------------------------------------------

        drawSectionHeading(doc, "PAYMENT TERMS");

        const paymentTermLines = documentData.payment_terms.map(term => {
            const amount =
                totalAmount * Number(term.percentage || 0) / 100;

            return `${term.percentage}% ${term.label} (${formatMoney(amount)}) – ${term.description}`;
        });

        drawBulletList(doc, paymentTermLines);

        // --------------------------------------------------
        // MAINTENANCE AND SUPPORT
        // --------------------------------------------------

        drawSectionHeading(doc, "MAINTENANCE & SUPPORT");

        drawParagraph(doc, documentData.maintenance_support);

        // --------------------------------------------------
        // TERMS AND CONDITIONS
        // --------------------------------------------------

        drawSectionHeading(doc, "TERMS & CONDITIONS");

        drawBulletList(doc, documentData.terms_conditions);

        // --------------------------------------------------
        // ACCEPTANCE + SIGNATURES
        // --------------------------------------------------

        ensureAcceptanceAndSignaturesFit(
            doc,
            documentData.acceptance_text
        );

        drawSectionHeading(doc, "ACCEPTANCE");

        drawParagraph(
            doc,
            documentData.acceptance_text,
            8
        );

        drawSignatureBoxes(
            doc,
            quotation,
            documentData
        );

        // --------------------------------------------------
        // FINAL PAGE FOOTER
        // --------------------------------------------------

        drawLastPageFooter(doc);

        doc.end();

    } catch (error) {
        console.error("Generate quotation PDF error:", error.message);

        if (!res.headersSent) {
            return res.status(500).json({
                success: false,
                message: "Could not generate quotation PDF"
            });
        }

        res.destroy(error);
    }
});

module.exports = router;