
const mysql = require("mysql2/promise");

const db = mysql.createPool({
    host: "localhost",
    user: "root",
    password: "Raja786#@",
    database: "quotation_system",
    port: 3306
});

db.getConnection()
    .then((connection) => {
        console.log("MySQL connected successfully");
        connection.release();
    })
    .catch((err) => {
        console.log("Database connection failed:", err.message);
    });

module.exports = db;
