const express = require("express");
const cors = require("cors");
const oracledb = require("oracledb");
const { getConnection } = require("./db");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
require("dotenv").config();

const app = express();
app.use(cors());
app.use(express.json()); 

const PORT = process.env.PORT || 5000;

/**
 * ปิดการเชื่อมต่อฐานข้อมูล Oracle อย่างปลอดภัย
 * @param {object} connection - Object การเชื่อมต่อ Oracle DB
 */
async function closeConnection(connection) {
    if (connection) {
        try {
            await connection.close();
        } catch (err) {
            console.error("Close connection error:", err.message);
        }
    }
}

// Middleware สำหรับตรวจสอบ JWT Token และดึงสิทธิ์ของผู้ใช้งาน
 
async function auth(req, res, next) {
    const header = req.headers.authorization;

    // ตรวจสอบว่าส่ง Authorization Header มาในรูปแบบ Bearer Token หรือไม่
    if (!header || !header.startsWith("Bearer ")) {
        return res.status(401).json({ message: "กรุณาเข้าสู่ระบบ" });
    }
    let connection;
    try {
        const token = header.split(" ")[1];
        // ถอดรหัส JWT Token
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET || "mini-project-secret"
        );
        connection = await getConnection();

        // ค้นหาข้อมูลพนักงาน แผนก และตำแหน่ง
        const employeeResult = await connection.execute(
            `SELECT
               e.EMP_ID,
               e.EMP_NAME,
               e.EMP_SURNAME,
               e.EMP_EMAIL,
               e.DEPT_ID,
               d.DEPT_NAME,
               e.POSITION_ID,
               p.POSITION_NAME
             FROM EMPLOYEES e
             LEFT JOIN DEPARTMENTS d ON d.DEPT_ID = e.DEPT_ID
             LEFT JOIN POSITIONS p ON p.POSITION_ID = e.POSITION_ID
             WHERE e.EMP_ID = :empId`,
            { empId: decoded.empId },
            { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        if (employeeResult.rows.length === 0) {
            return res.status(401).json({ message: "ไม่พบผู้ใช้งาน" });
        }
        const employee = employeeResult.rows[0];

        // ดึงรายการ Path สิทธิ์หน้าจอที่ตำแหน่งนี้สามารถเข้าถึงได้
        const permissionResult = await connection.execute(
            `SELECT s.SCREEN_PATH
             FROM POSITION_PERMISSIONS pp
             JOIN SCREENS s ON s.SCREEN_ID = pp.SCREEN_ID
             WHERE pp.POSITION_ID = :positionId
               AND pp.CAN_ACCESS = 'Y'
               AND s.SCREEN_PATH <> '/screens'
             ORDER BY s.SCREEN_ID`,
            { positionId: employee.POSITION_ID },
            { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );

        const permissions = permissionResult.rows.map(
            (row) => row.SCREEN_PATH
        );

        // ผูกข้อมูลผู้ใช้และสิทธิ์การใช้งานเข้ากับ req.user
        req.user = {
            empId: employee.EMP_ID,
            empname: `${employee.EMP_NAME || ""} ${employee.EMP_SURNAME || ""}`.trim(),
            empemail: employee.EMP_EMAIL,
            deptId: employee.DEPT_ID,
            deptName: employee.DEPT_NAME,
            positionId: employee.POSITION_ID,
            positionName: employee.POSITION_NAME,
            permissions,
        };
        next();
    } catch (error) {
        console.error("AUTH ERROR:", error.message);
        if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
            return res.status(401).json({
                message: "Session หมดอายุ กรุณาเข้าสู่ระบบใหม่",
            });
        }
        return res.status(500).json({
            message: "ไม่สามารถตรวจสอบสิทธิ์ผู้ใช้งานได้",
        });
    } finally {
        await closeConnection(connection);
    }
}

// Middleware เช็กสิทธิ์ว่าผู้ใช้มีสิทธิ์เข้าถึงอย่างน้อย 1 ใน Path ที่ระบุหรือไม่
function requireAnyPermission(...paths) {
    return (req, res, next) => {
        if (!paths.some(p => req.user?.permissions?.includes(p)))
            return res.status(403).json({ message: "ไม่มีสิทธิ์เข้าถึงข้อมูลนี้" });
        next();
    };
}

//ตรวจสอบชื่อซ้ำในตารางข้อมูล
async function duplicateName(connection, table, column, value, idColumn, id = null) {
    const result = await connection.execute(
        `SELECT COUNT(*) AS TOTAL FROM ${table} WHERE LOWER(TRIM(${column})) = LOWER(TRIM(:value)) AND (:id IS NULL OR ${idColumn} <> :id)`,
        { value: String(value).trim(), id: id === null ? null : Number(id) },
        { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );
    return result.rows[0].TOTAL > 0;
}

// ดึงวันที่และเวลาปัจจุบันตามโซนเวลาประเทศไทย (Asia/Bangkok)
function thailandNowParts() {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
    return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

// ตรวจสอบความถูกต้องของ Input ข้อมูลตารางเดินรถ
function validateScheduleInput({ routeId, scheduleDate, scheduleTime, empId, vehicleId, status }, { allowPast = false } = {}) {
    const validRoute = Number.isSafeInteger(Number(routeId)) && Number(routeId) > 0;
    const validDriver = empId !== null && empId !== undefined && String(empId).trim() !== '';
    const validVehicle = Number.isSafeInteger(Number(vehicleId)) && Number(vehicleId) > 0;
    if (!validRoute || !validDriver || !validVehicle)
        return 'กรุณาเลือกเส้นทาง คนขับ และรถให้ถูกต้อง';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(scheduleDate || '')) return 'รูปแบบวันที่ไม่ถูกต้อง';
    const [year, month, day] = scheduleDate.split('-').map(Number);
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() + 1 !== month || d.getUTCDate() !== day)
        return 'วันที่เดินรถไม่ถูกต้อง';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(scheduleTime || '')) return 'รูปแบบเวลาไม่ถูกต้อง';
    if (status && !['waiting', 'planned', 'in_progress', 'completed', 'cancelled'].includes(status))
        return 'สถานะรอบรถไม่ถูกต้อง';
    const now = thailandNowParts();
    if (!allowPast && (scheduleDate < now.date || (scheduleDate === now.date && scheduleTime < now.time)))
        return 'ไม่สามารถกำหนดวันหรือเวลาเดินรถย้อนหลังได้';
    return null;
}

// ล็อก Resource (พนักงาน, รถ, เส้นทาง) แบบ FOR UPDATE เพื่อป้องกันการทำรายการพร้อมกัน (Concurrency control)
async function lockScheduleResources(connection, { routeId, empId, vehicleId }) {
    for (const [table, column, id] of [
        ['EMPLOYEES', 'EMP_ID', empId], ['VEHICLES', 'VEHICLE_ID', vehicleId], ['ROUTES', 'ROUTE_ID', routeId]
    ]) {
        const result = await connection.execute(
            `SELECT ${column} FROM ${table} WHERE ${column} = :id FOR UPDATE WAIT 5`,
            { id: table === 'EMPLOYEES' ? String(id) : Number(id) }
        );
        if (!result.rows.length) throw Object.assign(new Error('ไม่พบข้อมูลคนขับ รถ หรือเส้นทางที่เลือก'), { status: 400 });
    }
}

// ตรวจสอบข้อขัดแย้งของตารางเดินรถ (ซ้ำวัน เวลา คนขับ รถ หรือเส้นทาง)
async function scheduleConflict(
    connection,
    { routeId, scheduleDate, scheduleTime, empId, vehicleId },
    excludeId = null
) {
    const result = await connection.execute(
        `SELECT
            SCHEDULE_ID, ROUTE_ID, EMP_ID, VEHICLE_ID, SCHEDULE_TIME
         FROM SCHEDULES
         WHERE TRUNC(SCHEDULE_DATE) = TO_DATE(:scheduleDate, 'YYYY-MM-DD')
           AND STATUS IN ('waiting', 'in_progress')
           AND (:excludeId IS NULL OR SCHEDULE_ID <> :excludeId)
           AND SCHEDULE_TIME = :scheduleTime
           AND (EMP_ID = :empId OR VEHICLE_ID = :vehicleId OR ROUTE_ID = :routeId)`,
        {
            scheduleDate,
            scheduleTime,
            empId: String(empId),
            vehicleId: Number(vehicleId),
            routeId: Number(routeId),
            excludeId
        },
        { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );

    if (result.rows.length === 0) return null;

    const row = result.rows[0];
    if (String(row.EMP_ID) === String(empId)) return "คนขับมีรอบรถในวันและเวลานี้แล้ว";
    if (Number(row.VEHICLE_ID) === Number(vehicleId)) return "รถคันนี้ถูกใช้งานในวันและเวลานี้แล้ว";
    return "เส้นทางนี้มีรอบรถในวันและเวลานี้แล้ว";
}

/**
 * Middleware ตรวจสอบสิทธิ์แบบเฉพาะเจาะจง Path เดียว
 */
function requirePermission(path) {
    return (req, res, next) => {
        if (!req.user?.permissions?.includes(path)) {
            return res.status(403).json({ message: "ไม่มีสิทธิ์เข้าใช้งานหน้านี้" });
        }
        next();
    };
}

// Check Health Check API
app.get("/", (req, res) => {
    res.json({ message: "Mini Project API is running" });
});

// API ดึงข้อมูลส่วนตัวของผู้ใช้งานปัจจุบันที่ล็อกอินอยู่
app.get("/api/me", auth, async (req, res) => {
    res.json({
        user: {
            empId: req.user.empId,
            empname: req.user.empname,
            empemail: req.user.empemail,
            deptId: req.user.deptId,
            deptName: req.user.deptName,
            positionId: req.user.positionId,
            positionName: req.user.positionName,
        },
        permissions: req.user.permissions,
    });
});

// LOGIN SYSTEM
app.post("/api/login", async (req, res) => {
    let connection;
    try {
        const { empemail, emppassword } = req.body;
        if (!empemail || !emppassword) {
            return res.status(400).json({ message: "กรุณากรอก Email และ Password" });
        }
        connection = await getConnection();

        // ค้นหาพนักงานจากอีเมล
        const result = await connection.execute(
            `SELECT
         e.EMP_ID AS EMPID, e.EMP_NAME AS EMPNAME, e.EMP_SURNAME AS EMPSURNAME,
         e.EMP_EMAIL AS EMPEMAIL, e.EMP_PASSWORD AS EMPPASSWORD,
         e.DEPT_ID, e.POSITION_ID, p.POSITION_NAME, d.DEPT_NAME
       FROM EMPLOYEES e
       LEFT JOIN POSITIONS p ON p.POSITION_ID = e.POSITION_ID
       LEFT JOIN DEPARTMENTS d ON d.DEPT_ID = e.DEPT_ID
       WHERE e.EMP_EMAIL = :empemail`,
            { empemail },
            { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        if (result.rows.length === 0) {
            return res.status(401).json({ message: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" });
        }

        const employee = result.rows[0];
        // เปรียบเทียบ Password ที่ส่งมากับ Hash ในฐานข้อมูล
        const passwordOk = await bcrypt.compare(emppassword, employee.EMPPASSWORD);
        if (!passwordOk) {
            return res.status(401).json({ message: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" });
        }

        // ดึงสิทธิ์หน้าจอ
        const permissionResult = await connection.execute(
            `SELECT s.SCREEN_PATH
       FROM POSITION_PERMISSIONS pp
       JOIN SCREENS s ON s.SCREEN_ID = pp.SCREEN_ID
       WHERE pp.POSITION_ID = :positionId
         AND pp.CAN_ACCESS = 'Y'
         AND s.SCREEN_PATH <> '/screens'
       ORDER BY s.SCREEN_ID`,
            { positionId: employee.POSITION_ID },
            { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );

        const permissions = permissionResult.rows.map((row) => row.SCREEN_PATH);

        const user = {
            empId: employee.EMPID,
            empname: `${employee.EMPNAME} ${employee.EMPSURNAME}`.trim(),
            empemail: employee.EMPEMAIL,
            deptId: employee.DEPT_ID,
            deptName: employee.DEPT_NAME,
            positionId: employee.POSITION_ID,
            positionName: employee.POSITION_NAME,
        };

        // สร้าง JWT Token อายุ 8 ชั่วโมง
        const token = jwt.sign(
            { empId: employee.EMPID, positionId: employee.POSITION_ID, permissions },
            process.env.JWT_SECRET || "mini-project-secret",
            { expiresIn: "8h" }
        );

        res.json({ user, permissions, token });
    } catch (error) {
        console.error("LOGIN ERROR:", error);
        res.status(500).json({ message: "Login failed", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// MASTER DATA MANAGEMENT (DYNAMIC ROUTER)

// คำนวณหา ID ถัดไปของ Master Table (MAX(ID)+1)
async function nextId(connection, table, column) {
    const allowed = {
        DEPARTMENTS: 'DEPT_ID', POSITIONS: 'POSITION_ID', SCREENS: 'SCREEN_ID',
        STOPS: 'STOP_ID', VEHICLE_TYPES: 'VEHICLE_TYPE_ID'
    };
    if (!allowed[table] || allowed[table] !== column) throw new Error("Invalid master table");
    const result = await connection.execute(`SELECT NVL(MAX(${column}),0)+1 AS NEXT_ID FROM ${table}`, [], { outFormat: oracledb.OUT_FORMAT_OBJECT });
    return result.rows[0].NEXT_ID;
}

// สร้าง CRUD Routes แบบไดนามิกสำหรับข้อมูล Master Data
function masterRoutes(table, path, idColumn, nameColumn, permissionPath = path) {
    // GET: ดึงข้อมูลทั้งหมด
    app.get(path, auth, requireAnyPermission(...(
        path === "/api/departments" ? ["/departments", "/employee"] :
            path === "/api/positions" ? ["/positions", "/employee", "/permission", "/schedules"] :
                ["/stops", "/routes", "/schedules"]
    )), async (req, res) => {
        let connection;
        try {
            connection = await getConnection();
            const result = await connection.execute(`SELECT ${idColumn}, ${nameColumn} FROM ${table} ORDER BY ${idColumn}`, [], { outFormat: oracledb.OUT_FORMAT_OBJECT });
            res.json(result.rows);
        } catch (error) { res.status(500).json({ message: "Cannot get data", error: error.message }); }
        finally { await closeConnection(connection); }
    });

    // POST: เพิ่มข้อมูลใหม่
    app.post(path, auth, requirePermission(permissionPath), async (req, res) => {
        let connection;
        try {
            const value = typeof req.body?.name === "string" ? req.body.name.trim() : "";
            if (!value) return res.status(400).json({ message: "กรุณากรอกชื่อ" });
            connection = await getConnection();
            if (await duplicateName(connection, table, nameColumn, value, idColumn)) return res.status(409).json({ message: "ชื่อนี้มีอยู่ในระบบแล้ว กรุณาใช้ชื่ออื่น" });
            const id = await nextId(connection, table, idColumn);
            await connection.execute(`INSERT INTO ${table} (${idColumn}, ${nameColumn}) VALUES (:id, :value)`, { id, value }, { autoCommit: true });
            res.status(201).json({ message: "เพิ่มข้อมูลสำเร็จ", id });
        } catch (error) { res.status(500).json({ message: "Cannot create data", error: error.message }); }
        finally { await closeConnection(connection); }
    });

    // PUT: แก้ไขข้อมูล
    app.put(`${path}/:id`, auth, requirePermission(permissionPath), async (req, res) => {
        let connection;
        try {
            const value = typeof req.body?.name === "string" ? req.body.name.trim() : "";
            if (!value) return res.status(400).json({ message: "กรุณากรอกชื่อ" });
            connection = await getConnection();
            if (await duplicateName(connection, table, nameColumn, value, idColumn, req.params.id)) return res.status(409).json({ message: "ชื่อนี้มีอยู่ในระบบแล้ว กรุณาใช้ชื่ออื่น" });
            await connection.execute(`UPDATE ${table} SET ${nameColumn}=:value WHERE ${idColumn}=:id`, { id: req.params.id, value }, { autoCommit: true });
            res.json({ message: "แก้ไขข้อมูลสำเร็จ" });
        } catch (error) { res.status(500).json({ message: "Cannot update data", error: error.message }); }
        finally { await closeConnection(connection); }
    });

    // DELETE: ลบข้อมูล
    app.delete(`${path}/:id`, auth, requirePermission(permissionPath), async (req, res) => {
        let connection;
        try {
            connection = await getConnection();
            await connection.execute(`DELETE FROM ${table} WHERE ${idColumn}=:id`, { id: req.params.id }, { autoCommit: true });
            res.json({ message: "ลบข้อมูลสำเร็จ" });
        } catch (error) { res.status(500).json({ message: "Cannot delete data", error: error.message }); }
        finally { await closeConnection(connection); }
    });
}

// เรียกใช้ masterRoutes สร้าง CRUD API
masterRoutes("DEPARTMENTS", "/api/departments", "DEPT_ID", "DEPT_NAME", "/departments");
masterRoutes("POSITIONS", "/api/positions", "POSITION_ID", "POSITION_NAME", "/positions");
masterRoutes("STOPS", "/api/stops", "STOP_ID", "STOP_NAME", "/stops");

// VEHICLE TYPES MANAGEMENT
app.get("/api/vehicle-types", auth, requireAnyPermission("/vehicle-types", "/vehicles", "/schedules"), async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        const result = await connection.execute(
            `SELECT VEHICLE_TYPE_ID, TYPE_NAME, SEATS FROM VEHICLE_TYPES ORDER BY VEHICLE_TYPE_ID`,
            [], { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        res.json(result.rows);
    } catch (error) {
        res.status(500).json({ message: "Cannot get vehicle types", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

app.post("/api/vehicle-types", auth, requirePermission("/vehicle-types"), async (req, res) => {
    let connection;
    try {
        const typeName = typeof req.body?.name === "string" ? req.body.name.trim() : "";
        const seats = Number(req.body.seats);
        if (!typeName || !seats || seats <= 0) {
            return res.status(400).json({ message: "กรุณากรอกชื่อประเภทและจำนวนที่นั่งให้ถูกต้อง" });
        }
        connection = await getConnection();
        const result = await connection.execute(
            `SELECT NVL(MAX(VEHICLE_TYPE_ID),0)+1 AS NEXT_ID FROM VEHICLE_TYPES`, [],
            { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        if (await duplicateName(connection, "VEHICLE_TYPES", "TYPE_NAME", typeName, "VEHICLE_TYPE_ID")) return res.status(409).json({ message: "ชื่อประเภทรถนี้มีอยู่แล้ว" });
        const id = result.rows[0].NEXT_ID;
        await connection.execute(
            `INSERT INTO VEHICLE_TYPES (VEHICLE_TYPE_ID, TYPE_NAME, SEATS) VALUES (:id, :typeName, :seats)`,
            { id, typeName, seats }, { autoCommit: true }
        );
        res.status(201).json({ message: "เพิ่มประเภทรถสำเร็จ", id });
    } catch (error) {
        res.status(500).json({ message: "Cannot create vehicle type", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

app.put("/api/vehicle-types/:id", auth, requirePermission("/vehicle-types"), async (req, res) => {
    let connection;
    try {
        const typeName = typeof req.body?.name === "string" ? req.body.name.trim() : "";
        const seats = Number(req.body.seats);
        if (!typeName || !seats || seats <= 0) {
            return res.status(400).json({ message: "กรุณากรอกชื่อประเภทและจำนวนที่นั่งให้ถูกต้อง" });
        }
        connection = await getConnection();
        if (await duplicateName(connection, "VEHICLE_TYPES", "TYPE_NAME", typeName, "VEHICLE_TYPE_ID", req.params.id)) return res.status(409).json({ message: "ชื่อประเภทรถนี้มีอยู่แล้ว" });
        await connection.execute(
            `UPDATE VEHICLE_TYPES SET TYPE_NAME=:typeName, SEATS=:seats WHERE VEHICLE_TYPE_ID=:id`,
            { id: req.params.id, typeName, seats }, { autoCommit: true }
        );
        res.json({ message: "แก้ไขประเภทรถสำเร็จ" });
    } catch (error) {
        res.status(500).json({ message: "Cannot update vehicle type", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

app.delete("/api/vehicle-types/:id", auth, requirePermission("/vehicle-types"), async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        await connection.execute(`DELETE FROM VEHICLE_TYPES WHERE VEHICLE_TYPE_ID=:id`, { id: req.params.id }, { autoCommit: true });
        res.json({ message: "ลบประเภทรถสำเร็จ" });
    } catch (error) {
        res.status(500).json({ message: "Cannot delete vehicle type", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// EMPLOYEE MANAGEMENT

// สร้างรหัสพนักงานอัตโนมัติตามปี พ.ศ. เช่น EMP69001
async function generateEmpId(connection) {
    const buddhistYear = new Date().getFullYear() + 543;
    const yearCode = String(buddhistYear).slice(-2);
    const prefix = `EMP${yearCode}`;

    const result = await connection.execute(
        `SELECT MAX(UPPER(EMP_ID)) AS MAXID FROM EMPLOYEES WHERE UPPER(EMP_ID) LIKE :prefix`,
        { prefix: `${prefix}%` },
        { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );

    let runningNumber = 1;
    if (result.rows[0]?.MAXID) {
        const maxId = String(result.rows[0].MAXID).toUpperCase();
        const lastNumber = parseInt(maxId.substring(prefix.length), 10);
        if (!Number.isNaN(lastNumber)) runningNumber = lastNumber + 1;
    }

    return `${prefix}${String(runningNumber).padStart(3, "0")}`;
}

// ดึงรายการพนักงาน (รองรับ Search)
app.get("/api/employees", auth, requirePermission("/employee"), async (req, res) => {
    let connection;
    try {
        const { search } = req.query;
        connection = await getConnection();

        let sql = `
            SELECT
                e.EMP_ID AS EMPID, e.EMP_NAME AS EMPNAME, e.EMP_SURNAME AS EMPSURNAME,
                e.EMP_EMAIL AS EMPEMAIL, e.DEPT_ID, d.DEPT_NAME, e.POSITION_ID, p.POSITION_NAME
            FROM EMPLOYEES e
            LEFT JOIN DEPARTMENTS d ON d.DEPT_ID = e.DEPT_ID
            LEFT JOIN POSITIONS p ON p.POSITION_ID = e.POSITION_ID
        `;
        const binds = {};

        if (search && search.trim() !== "") {
            sql += `
                WHERE LOWER(e.EMP_ID) LIKE :searchTerm
                   OR LOWER(e.EMP_NAME) LIKE :searchTerm
                   OR LOWER(e.EMP_SURNAME) LIKE :searchTerm
                   OR LOWER(e.EMP_EMAIL) LIKE :searchTerm
                   OR LOWER(d.DEPT_NAME) LIKE :searchTerm
                   OR LOWER(p.POSITION_NAME) LIKE :searchTerm
            `;
            binds.searchTerm = `%${search.trim().toLowerCase()}%`;
        }

        sql += ` ORDER BY UPPER(e.EMP_ID)`;
        const result = await connection.execute(sql, binds, { outFormat: oracledb.OUT_FORMAT_OBJECT });
        res.json(result.rows);
    } catch (error) {
        res.status(500).json({ message: "Cannot get employees", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// เพิ่มพนักงานใหม่
app.post("/api/employees", auth, requirePermission("/employee"), async (req, res) => {
    let connection;
    try {
        const { empname, empsurname, empemail, emppassword, deptId, positionId } = req.body;
        if (!empname || !empsurname || !empemail || !emppassword || !deptId || !positionId) {
            return res.status(400).json({ message: "กรุณากรอกข้อมูล Employee ให้ครบ" });
        }

        connection = await getConnection();

        // เช็กชื่อ-นามสกุล หรืออีเมลซ้ำ
        const dupe = await connection.execute(
            `SELECT COUNT(*) AS TOTAL FROM EMPLOYEES
             WHERE (LOWER(TRIM(EMP_EMAIL)) = LOWER(TRIM(:email))
               OR (LOWER(TRIM(EMP_NAME)) = LOWER(TRIM(:firstName)) AND LOWER(TRIM(EMP_SURNAME)) = LOWER(TRIM(:lastName))))
               AND (:excludeId IS NULL OR EMP_ID <> :excludeId)`,
            { email: empemail, firstName: empname, lastName: empsurname, excludeId: null },
            { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        if (dupe.rows[0].TOTAL > 0) return res.status(409).json({ message: "ชื่อ-นามสกุล หรืออีเมลพนักงานซ้ำกับที่มีอยู่แล้ว" });

        const empId = await generateEmpId(connection);
        const hashedPassword = await bcrypt.hash(emppassword, 10);

        await connection.execute(
            `INSERT INTO EMPLOYEES
              (EMP_ID, EMP_NAME, EMP_SURNAME, EMP_EMAIL, EMP_PASSWORD, DEPT_ID, POSITION_ID)
             VALUES
              (:empId, :empname, :empsurname, :empemail, :emppassword, :deptId, :positionId)`,
            { empId, empname, empsurname, empemail, emppassword: hashedPassword, deptId, positionId },
            { autoCommit: true }
        );

        res.status(201).json({ message: "เพิ่ม Employee สำเร็จ", empId });
    } catch (error) {
        console.error("CREATE EMPLOYEE ERROR:", error);
        res.status(500).json({ message: "Cannot create employee", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// แก้ไขข้อมูลพนักงาน
app.put("/api/employees/:id", auth, requirePermission("/employee"), async (req, res) => {
    let connection;
    try {
        const empId = req.params.id;
        const { empname, empsurname, empemail, emppassword, deptId, positionId } = req.body;

        connection = await getConnection();

        const dupe = await connection.execute(
            `SELECT COUNT(*) AS TOTAL FROM EMPLOYEES
             WHERE (LOWER(TRIM(EMP_EMAIL)) = LOWER(TRIM(:email))
               OR (LOWER(TRIM(EMP_NAME)) = LOWER(TRIM(:firstName)) AND LOWER(TRIM(EMP_SURNAME)) = LOWER(TRIM(:lastName))))
               AND (:excludeId IS NULL OR EMP_ID <> :excludeId)`,
            { email: empemail, firstName: empname, lastName: empsurname, excludeId: empId },
            { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        if (dupe.rows[0].TOTAL > 0) return res.status(409).json({ message: "ชื่อ-นามสกุล หรืออีเมลพนักงานซ้ำกับที่มีอยู่แล้ว" });

        // หากมีการเปลี่ยน Password ให้ Hash รหัสใหม่
        if (emppassword && emppassword.trim() !== "") {
            const hashedPassword = await bcrypt.hash(emppassword, 10);
            await connection.execute(
                `UPDATE EMPLOYEES
                 SET EMP_NAME = :empname, EMP_SURNAME = :empsurname, EMP_EMAIL = :empemail,
                     EMP_PASSWORD = :emppassword, DEPT_ID = :deptId, POSITION_ID = :positionId
                 WHERE EMP_ID = :empId`,
                { empId, empname, empsurname, empemail, emppassword: hashedPassword, deptId, positionId },
                { autoCommit: true }
            );
        } else {
            await connection.execute(
                `UPDATE EMPLOYEES
                 SET EMP_NAME = :empname, EMP_SURNAME = :empsurname, EMP_EMAIL = :empemail,
                     DEPT_ID = :deptId, POSITION_ID = :positionId
                 WHERE EMP_ID = :empId`,
                { empId, empname, empsurname, empemail, deptId, positionId },
                { autoCommit: true }
            );
        }

        res.json({ message: "แก้ไข Employee สำเร็จ" });
    } catch (error) {
        res.status(500).json({ message: "Cannot update employee", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// ลบพนักงาน
app.delete("/api/employees/:id", auth, requirePermission("/employee"), async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        await connection.execute(`DELETE FROM EMPLOYEES WHERE EMP_ID = :empId`, { empId: req.params.id }, { autoCommit: true });
        res.json({ message: "ลบ Employee สำเร็จ" });
    } catch (error) {
        res.status(500).json({ message: "Cannot delete employee", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// DYNAMIC PERMISSION MANAGEMENT

// ดึงรายการสิทธิ์ตาม Position ID
app.get("/api/permissions/:positionId", auth, requirePermission("/permission"), async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        const result = await connection.execute(
            `SELECT
               s.SCREEN_ID, s.SCREEN_NAME, s.SCREEN_PATH,
               CASE WHEN pp.CAN_ACCESS = 'Y' THEN 'Y' ELSE 'N' END AS CAN_ACCESS
             FROM SCREENS s
             LEFT JOIN POSITION_PERMISSIONS pp
               ON pp.SCREEN_ID = s.SCREEN_ID AND pp.POSITION_ID = :positionId
             ORDER BY s.SCREEN_ID`,
            { positionId: req.params.positionId },
            { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        res.json(result.rows);
    } catch (error) {
        res.status(500).json({ message: "Cannot get permissions", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// บันทึกปรับเปลี่ยนสิทธิ์ (ใช้ MERGE INTO ของ Oracle)
app.put("/api/permissions", auth, requirePermission("/permission"), async (req, res) => {
    let connection;
    try {
        const { positionId, permissions } = req.body;
        if (!positionId || !Array.isArray(permissions)) {
            return res.status(400).json({ message: "ข้อมูลสิทธิ์ไม่ถูกต้อง" });
        }
        connection = await getConnection();

        for (const item of permissions) {
            await connection.execute(
                `MERGE INTO POSITION_PERMISSIONS pp
                 USING (
                   SELECT :positionId AS POSITION_ID, :screenId AS SCREEN_ID, :canAccess AS CAN_ACCESS
                   FROM dual
                 ) src
                 ON (pp.POSITION_ID = src.POSITION_ID AND pp.SCREEN_ID = src.SCREEN_ID)
                 WHEN MATCHED THEN
                   UPDATE SET pp.CAN_ACCESS = src.CAN_ACCESS
                 WHEN NOT MATCHED THEN
                   INSERT (POSITION_ID, SCREEN_ID, CAN_ACCESS)
                   VALUES (src.POSITION_ID, src.SCREEN_ID, src.CAN_ACCESS)`,
                {
                    positionId,
                    screenId: item.screenId,
                    canAccess: item.canAccess ? "Y" : "N",
                }
            );
        }

        await connection.commit();
        res.json({ message: "บันทึกสิทธิ์สำเร็จ" });
    } catch (err) {
        console.error("UPDATE PERMISSION ERROR:", err);
        res.status(500).json({ message: "Cannot update permissions", error: err.message });
    } finally {
        await closeConnection(connection);
    }
});

// DRIVERS LIST
app.get("/api/drivers", auth, requirePermission("/schedules"), async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        const result = await connection.execute(
            `SELECT e.EMP_ID AS EMPID, e.EMP_NAME AS EMPNAME, e.EMP_SURNAME AS EMPSURNAME
             FROM EMPLOYEES e
             JOIN POSITIONS p ON p.POSITION_ID = e.POSITION_ID
             WHERE LOWER(TRIM(p.POSITION_NAME)) = 'driver'
             ORDER BY e.EMP_ID`,
            [], { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        res.json(result.rows);
    } catch (error) {
        res.status(500).json({ message: "Cannot get drivers", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// ROUTE MANAGEMENT

// ดึงรายการเส้นทางพร้อมรายละเอียดจุดจอด
app.get("/api/routes", auth, requireAnyPermission("/routes", "/schedules"), async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        const routeResult = await connection.execute(
            `SELECT ROUTE_ID, ROUTE_NAME FROM ROUTES ORDER BY ROUTE_ID`,
            [], { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );

        const routes = [];
        for (const route of routeResult.rows) {
            const stopResult = await connection.execute(
                `SELECT rs.STOP_ORDER, rs.STOP_ID, s.STOP_NAME, rs.MINUTES_FROM_PREVIOUS
                 FROM ROUTE_STOPS rs
                 JOIN STOPS s ON s.STOP_ID = rs.STOP_ID
                 WHERE rs.ROUTE_ID = :routeId
                 ORDER BY rs.STOP_ORDER`,
                { routeId: route.ROUTE_ID },
                { outFormat: oracledb.OUT_FORMAT_OBJECT }
            );

            const totalMinutes = stopResult.rows.reduce(
                (sum, row) => sum + Number(row.MINUTES_FROM_PREVIOUS || 0), 0
            );

            routes.push({
                routeId: route.ROUTE_ID,
                routeName: route.ROUTE_NAME,
                totalMinutes,
                stops: stopResult.rows,
            });
        }

        res.json(routes);
    } catch (error) {
        res.status(500).json({ message: "Cannot get routes", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// เพิ่มเส้นทางใหม่
app.post("/api/routes", auth, requirePermission("/routes"), async (req, res) => {
    let connection;
    try {
        const { routeName, stops } = req.body;
        if (!routeName || !Array.isArray(stops) || stops.length < 2) {
            return res.status(400).json({ message: "Route ต้องมีชื่อและอย่างน้อย 2 จุด" });
        }

        connection = await getConnection();
        if (await duplicateName(connection, "ROUTES", "ROUTE_NAME", routeName, "ROUTE_ID")) {
            return res.status(409).json({ message: "ชื่อเส้นทางซ้ำกับข้อมูลที่มีอยู่" });
        }

        const idResult = await connection.execute(
            `SELECT NVL(MAX(ROUTE_ID), 0) + 1 AS NEXT_ID FROM ROUTES`,
            [], { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        const routeId = idResult.rows[0].NEXT_ID;

        await connection.execute(
            `INSERT INTO ROUTES (ROUTE_ID, ROUTE_NAME) VALUES (:routeId, :routeName)`,
            { routeId, routeName }
        );

        for (let i = 0; i < stops.length; i++) {
            await connection.execute(
                `INSERT INTO ROUTE_STOPS (ROUTE_ID, STOP_ORDER, STOP_ID, MINUTES_FROM_PREVIOUS)
                 VALUES (:routeId, :stopOrder, :stopId, :minutes)`,
                {
                    routeId,
                    stopOrder: i + 1,
                    stopId: Number(stops[i].stopId),
                    minutes: i === 0 ? 0 : Number(stops[i].minutes || 0),
                }
            );
        }

        await connection.commit();
        res.status(201).json({ message: "เพิ่ม Route สำเร็จ", routeId });
    } catch (error) {
        if (connection) await connection.rollback();
        res.status(500).json({ message: "Cannot create route", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// แก้ไขเส้นทาง
app.put("/api/routes/:id", auth, requirePermission("/routes"), async (req, res) => {
    let connection;
    try {
        const routeId = Number(req.params.id);
        const { routeName, stops } = req.body;

        if (!routeName || !Array.isArray(stops) || stops.length < 2) {
            return res.status(400).json({ message: "Route ต้องมีชื่อและอย่างน้อย 2 จุด" });
        }

        const stopIds = stops.map((s) => Number(s.stopId));
        if (stopIds.some((id) => !id) || new Set(stopIds).size !== stopIds.length) {
            return res.status(400).json({ message: "กรุณาเลือกจุดจอดให้ครบและห้ามซ้ำกันในเส้นทางเดียว" });
        }

        connection = await getConnection();
        if (await duplicateName(connection, "ROUTES", "ROUTE_NAME", routeName, "ROUTE_ID", routeId)) {
            return res.status(409).json({ message: "ชื่อเส้นทางซ้ำกับข้อมูลที่มีอยู่" });
        }

        await connection.execute(`UPDATE ROUTES SET ROUTE_NAME = :routeName WHERE ROUTE_ID = :routeId`, { routeName, routeId });
        await connection.execute(`DELETE FROM ROUTE_STOPS WHERE ROUTE_ID = :routeId`, { routeId });

        for (let i = 0; i < stops.length; i++) {
            await connection.execute(
                `INSERT INTO ROUTE_STOPS (ROUTE_ID, STOP_ORDER, STOP_ID, MINUTES_FROM_PREVIOUS)
                 VALUES (:routeId, :stopOrder, :stopId, :minutes)`,
                {
                    routeId,
                    stopOrder: i + 1,
                    stopId: Number(stops[i].stopId),
                    minutes: i === 0 ? 0 : Math.max(0, Number(stops[i].minutes || 0)),
                }
            );
        }

        await connection.commit();
        res.json({ message: "แก้ไข Route สำเร็จ" });
    } catch (error) {
        if (connection) await connection.rollback();
        res.status(500).json({ message: "Cannot update route", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// ลบเส้นทาง
app.delete("/api/routes/:id", auth, requirePermission("/routes"), async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        await connection.execute(`DELETE FROM ROUTES WHERE ROUTE_ID = :routeId`, { routeId: req.params.id }, { autoCommit: true });
        res.json({ message: "ลบ Route สำเร็จ" });
    } catch (error) {
        res.status(500).json({ message: "Cannot delete route", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// VEHICLES MANAGEMENT
app.get("/api/vehicles", auth, requireAnyPermission("/vehicles", "/schedules"), async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        const result = await connection.execute(
            `SELECT v.VEHICLE_ID, v.LICENSE_PLATE, v.STATUS,
                    v.VEHICLE_TYPE_ID, vt.TYPE_NAME, vt.SEATS
             FROM VEHICLES v
             JOIN VEHICLE_TYPES vt ON vt.VEHICLE_TYPE_ID = v.VEHICLE_TYPE_ID
             ORDER BY v.VEHICLE_ID`,
            [], { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        res.json(result.rows);
    } catch (error) {
        res.status(500).json({ message: "Cannot get vehicles", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

app.post("/api/vehicles", auth, requirePermission("/vehicles"), async (req, res) => {
    let connection;
    try {
        const licensePlate = String(req.body?.licensePlate ?? "").trim();
        const status = String(req.body?.status ?? "active").trim().toLowerCase();
        const allowedStatuses = ["active", "inactive", "maintenance"];

        if (!allowedStatuses.includes(status)) return res.status(400).json({ message: "สถานะรถไม่ถูกต้อง" });

        const vehicleTypeId = Number(req.body?.vehicleTypeId);
        if (!licensePlate || !status || !Number.isSafeInteger(vehicleTypeId) || vehicleTypeId <= 0) {
            return res.status(400).json({ message: "กรุณากรอกข้อมูลรถให้ถูกต้อง" });
        }

        connection = await getConnection();

        const duplicate = await connection.execute(
            `SELECT COUNT(*) AS TOTAL FROM VEHICLES WHERE LOWER(TRIM(LICENSE_PLATE)) = LOWER(:licensePlate)`,
            { licensePlate }, { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        if (duplicate.rows[0].TOTAL > 0) return res.status(409).json({ message: "ทะเบียนรถนี้มีอยู่แล้ว" });

        const typeCheck = await connection.execute(
            `SELECT COUNT(*) AS TOTAL FROM VEHICLE_TYPES WHERE VEHICLE_TYPE_ID = :vehicleTypeId`,
            { vehicleTypeId }, { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        if (typeCheck.rows[0].TOTAL === 0) return res.status(400).json({ message: "ไม่พบประเภทรถที่เลือก" });

        const idResult = await connection.execute(
            `SELECT NVL(MAX(VEHICLE_ID), 0) + 1 AS NEXT_ID FROM VEHICLES`,
            [], { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        const vehicleId = idResult.rows[0].NEXT_ID;

        await connection.execute(
            `INSERT INTO VEHICLES (VEHICLE_ID, LICENSE_PLATE, STATUS, VEHICLE_TYPE_ID)
             VALUES (:vehicleId, :licensePlate, :status, :vehicleTypeId)`,
            { vehicleId, licensePlate, status, vehicleTypeId },
            { autoCommit: true }
        );

        return res.status(201).json({ message: "เพิ่มรถสำเร็จ", vehicleId });
    } catch (error) {
        console.error("CREATE VEHICLE ERROR:", error);
        if (error.errorNum === 1) return res.status(409).json({ message: "ทะเบียนรถหรือรหัสรถซ้ำ" });
        if (error.errorNum === 2291) return res.status(400).json({ message: "ไม่พบประเภทรถในฐานข้อมูล" });
        if (error.errorNum === 2290) return res.status(400).json({ message: "สถานะรถไม่ตรงตามที่ฐานข้อมูลกำหนด" });
        return res.status(500).json({ message: "ไม่สามารถเพิ่มรถได้", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

app.put("/api/vehicles/:id", auth, requirePermission("/vehicles"), async (req, res) => {
    let connection;
    try {
        const vehicleId = Number(req.params.id);
        const licensePlate = String(req.body?.licensePlate ?? "").trim();
        const status = String(req.body?.status ?? "").trim().toLowerCase();
        const vehicleTypeId = Number(req.body?.vehicleTypeId);
        const allowedStatuses = ["active", "inactive", "maintenance"];

        if (!Number.isSafeInteger(vehicleId) || vehicleId <= 0 || !licensePlate || !allowedStatuses.includes(status) || !Number.isSafeInteger(vehicleTypeId) || vehicleTypeId <= 0) {
            return res.status(400).json({ message: "กรุณากรอกข้อมูลรถให้ถูกต้อง" });
        }

        connection = await getConnection();

        const duplicate = await connection.execute(
            `SELECT COUNT(*) AS TOTAL FROM VEHICLES
             WHERE LOWER(TRIM(LICENSE_PLATE)) = LOWER(:licensePlate) AND VEHICLE_ID <> :vehicleId`,
            { licensePlate, vehicleId }, { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        if (duplicate.rows[0].TOTAL > 0) return res.status(409).json({ message: "ทะเบียนรถนี้มีอยู่แล้ว" });

        const result = await connection.execute(
            `UPDATE VEHICLES
             SET LICENSE_PLATE = :licensePlate, STATUS = :status, VEHICLE_TYPE_ID = :vehicleTypeId
             WHERE VEHICLE_ID = :vehicleId`,
            { licensePlate, status, vehicleTypeId, vehicleId },
            { autoCommit: true }
        );

        if (result.rowsAffected === 0) return res.status(404).json({ message: "ไม่พบรถที่ต้องการแก้ไข" });
        return res.json({ message: "แก้ไขรถสำเร็จ" });
    } catch (error) {
        console.error("UPDATE VEHICLE ERROR:", error);
        if (error.errorNum === 1) return res.status(409).json({ message: "ทะเบียนรถซ้ำกับข้อมูลเดิม" });
        if (error.errorNum === 2290) return res.status(400).json({ message: "สถานะรถไม่ถูกต้อง" });
        if (error.errorNum === 2291) return res.status(400).json({ message: "ไม่พบประเภทรถที่เลือก" });
        return res.status(500).json({ message: "ไม่สามารถแก้ไขรถได้" });
    } finally {
        await closeConnection(connection);
    }
});

app.delete("/api/vehicles/:id", auth, requirePermission("/vehicles"), async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        await connection.execute(`DELETE FROM VEHICLES WHERE VEHICLE_ID=:vehicleId`, { vehicleId: req.params.id }, { autoCommit: true });
        res.json({ message: "ลบรถสำเร็จ" });
    } catch (error) {
        res.status(500).json({ message: "Cannot delete vehicle", error: error.message });
    } finally { await closeConnection(connection); }
});

// SCHEDULE MANAGEMENT

// ดึงรายการตารางเดินรถทั้งหมด
app.get("/api/schedules", auth, requirePermission("/schedules"), async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        const result = await connection.execute(
            `SELECT
                s.SCHEDULE_ID, s.ROUTE_ID, r.ROUTE_NAME,
                TO_CHAR(s.SCHEDULE_DATE, 'YYYY-MM-DD') AS SCHEDULE_DATE,
                s.SCHEDULE_TIME, s.EMP_ID,
                e.EMP_NAME AS EMPNAME, e.EMP_SURNAME AS EMPSURNAME,
                s.VEHICLE_ID, v.LICENSE_PLATE, vt.TYPE_NAME AS VEHICLE_TYPE,
                s.STATUS
             FROM SCHEDULES s
             LEFT JOIN ROUTES r ON r.ROUTE_ID = s.ROUTE_ID
             LEFT JOIN EMPLOYEES e ON e.EMP_ID = s.EMP_ID
             LEFT JOIN VEHICLES v ON v.VEHICLE_ID = s.VEHICLE_ID
             LEFT JOIN VEHICLE_TYPES vt ON vt.VEHICLE_TYPE_ID = v.VEHICLE_TYPE_ID
             ORDER BY s.SCHEDULE_DATE DESC, s.SCHEDULE_TIME, s.SCHEDULE_ID DESC`,
            [], { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        res.json(result.rows);
    } catch (error) {
        console.error("GET /api/schedules ERROR:", error);
        res.status(500).json({ message: "Cannot get schedules", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// ตรวจสอบว่าพนักงานรายดังกล่าวมีตำแหน่งเป็น Driver หรือไม่
async function checkScheduleDriver(connection, empId) {
    const result = await connection.execute(
        `SELECT e.EMP_ID
         FROM EMPLOYEES e
         JOIN POSITIONS p ON p.POSITION_ID = e.POSITION_ID
         WHERE e.EMP_ID = :empId AND LOWER(TRIM(p.POSITION_NAME)) = 'driver'`,
        { empId },
        { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );
    return result.rows.length > 0;
}

// สร้างรอบรถใหม่
app.post("/api/schedules", auth, requirePermission("/schedules"), async (req, res) => {
    let connection;
    try {
        const { routeId, scheduleDate, scheduleTime, empId, vehicleId, status } = req.body;

        if (!routeId || !scheduleDate || !scheduleTime || !empId || !vehicleId) {
            return res.status(400).json({ message: "กรุณากรอกข้อมูลรอบรถให้ครบ" });
        }

        const validationError = validateScheduleInput(req.body);
        if (validationError) return res.status(400).json({ message: validationError });

        connection = await getConnection();

        const validDriver = await checkScheduleDriver(connection, empId);
        if (!validDriver) return res.status(400).json({ message: "พนักงานที่เลือกไม่ใช่ Driver" });

        // ล็อก Resource และตรวจสอบเวลาซ้ำ
        await lockScheduleResources(connection, { routeId, empId, vehicleId });
        const conflict = await scheduleConflict(connection, { routeId, scheduleDate, scheduleTime, empId, vehicleId });
        if (conflict) return res.status(409).json({ message: conflict });

        // ล็อกตาราง SCHEDULES เพื่อ Serialize การหา ID ใหม่
        await connection.execute('LOCK TABLE SCHEDULES IN EXCLUSIVE MODE WAIT 5');
        const finalConflict = await scheduleConflict(connection, { routeId, scheduleDate, scheduleTime, empId, vehicleId });
        if (finalConflict) return res.status(409).json({ message: finalConflict });

        const idResult = await connection.execute(
            `SELECT NVL(MAX(SCHEDULE_ID), 0) + 1 AS NEXT_ID FROM SCHEDULES`,
            [], { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        const scheduleId = idResult.rows[0].NEXT_ID;

        await connection.execute(
            `INSERT INTO SCHEDULES (SCHEDULE_ID, ROUTE_ID, SCHEDULE_DATE, SCHEDULE_TIME, EMP_ID, VEHICLE_ID, STATUS)
             VALUES (:scheduleId, :routeId, TO_DATE(:scheduleDate, 'YYYY-MM-DD'), :scheduleTime, :empId, :vehicleId, :status)`,
            {
                scheduleId, routeId, scheduleDate, scheduleTime, empId, vehicleId,
                status: status || "waiting",
            },
            { autoCommit: true }
        );

        res.status(201).json({ message: "เพิ่มรอบรถสำเร็จ", scheduleId });
    } catch (error) {
        console.error("POST /api/schedules ERROR:", error);
        res.status(error.status || (error.errorNum === 30006 ? 409 : 500)).json({
            message: "Cannot create schedule", error: error.message,
        });
    } finally {
        await closeConnection(connection);
    }
});

// แก้ไขรอบรถ
app.put("/api/schedules/:id", auth, requirePermission("/schedules"), async (req, res) => {
    let connection;
    try {
        const scheduleId = Number(req.params.id);
        const { routeId, scheduleDate, scheduleTime, empId, vehicleId, status } = req.body;
        const finalStatus = String(status || "waiting").trim().toLowerCase();

        if (!Number.isSafeInteger(scheduleId) || scheduleId <= 0) {
            return res.status(400).json({ message: "รหัสรอบรถไม่ถูกต้อง" });
        }

        if (!routeId || !scheduleDate || !scheduleTime || !empId || !vehicleId) {
            return res.status(400).json({ message: "กรุณากรอกข้อมูลให้ครบ" });
        }

        const allowedStatuses = ["waiting", "in_progress", "completed", "cancelled"];
        if (!allowedStatuses.includes(finalStatus)) {
            return res.status(400).json({ message: "สถานะรอบรถไม่ถูกต้อง" });
        }

        const validationError = validateScheduleInput(
            { routeId, scheduleDate, scheduleTime, empId, vehicleId, status: finalStatus },
            { allowPast: true }
        );
        if (validationError) return res.status(400).json({ message: validationError });

        connection = await getConnection();

        const existing = await connection.execute(
            `SELECT SCHEDULE_ID FROM SCHEDULES WHERE SCHEDULE_ID = :scheduleId`,
            { scheduleId }, { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );

        if (existing.rows.length === 0) return res.status(404).json({ message: "ไม่พบรอบรถที่ต้องการแก้ไข" });

        const validDriver = await checkScheduleDriver(connection, empId);
        if (!validDriver) return res.status(400).json({ message: "พนักงานที่เลือกไม่ใช่ Driver" });

        await lockScheduleResources(connection, { routeId, empId, vehicleId });

        // ตรวจสอบ Conflict เฉพาะสถานะที่กำลังดำเนินการ
        if (finalStatus === "waiting" || finalStatus === "in_progress") {
            const conflict = await scheduleConflict(
                connection,
                { routeId, scheduleDate, scheduleTime, empId, vehicleId },
                scheduleId
            );
            if (conflict) return res.status(409).json({ message: conflict });
        }

        const result = await connection.execute(
            `UPDATE SCHEDULES
             SET ROUTE_ID = :routeId,
                 SCHEDULE_DATE = TO_DATE(:scheduleDate, 'YYYY-MM-DD'),
                 SCHEDULE_TIME = :scheduleTime,
                 EMP_ID = :empId,
                 VEHICLE_ID = :vehicleId,
                 STATUS = :status
             WHERE SCHEDULE_ID = :scheduleId`,
            {
                routeId: Number(routeId), scheduleDate, scheduleTime,
                empId: String(empId), vehicleId: Number(vehicleId),
                status: finalStatus, scheduleId,
            },
            { autoCommit: true }
        );

        if (result.rowsAffected === 0) return res.status(404).json({ message: "ไม่พบรอบรถ" });

        return res.json({ message: "แก้ไขรอบรถสำเร็จ", scheduleId, status: finalStatus });
    } catch (error) {
        console.error("PUT /api/schedules ERROR:", error);
        if (connection) {
            try { await connection.rollback(); } catch (rollbackError) { console.error("ROLLBACK ERROR:", rollbackError); }
        }
        if (error.errorNum === 1) return res.status(409).json({ message: "ข้อมูลรอบรถซ้ำกับที่มีอยู่แล้ว" });
        if (error.errorNum === 2290) return res.status(400).json({ message: "ข้อมูลไม่ตรงตามเงื่อนไขที่ฐานข้อมูลกำหนด" });
        if (error.errorNum === 2291) return res.status(400).json({ message: "ไม่พบข้อมูลเส้นทาง คนขับ หรือรถที่เลือก" });
        if (error.errorNum === 30006) return res.status(409).json({ message: "ข้อมูลกำลังถูกใช้งาน กรุณาลองอีกครั้ง" });

        return res.status(error.status || 500).json({ message: "ไม่สามารถแก้ไขรอบรถได้", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// ลบรอบรถ
app.delete("/api/schedules/:id", auth, requirePermission("/schedules"), async (req, res) => {
    let connection;
    try {
        const scheduleId = Number(req.params.id);
        connection = await getConnection();
        const result = await connection.execute(
            `DELETE FROM SCHEDULES WHERE SCHEDULE_ID = :scheduleId`,
            { scheduleId }, { autoCommit: true }
        );

        if (result.rowsAffected === 0) return res.status(404).json({ message: "ไม่พบรอบรถ" });
        res.json({ message: "ลบรอบรถสำเร็จ" });
    } catch (error) {
        console.error("DELETE /api/schedules ERROR:", error);
        res.status(500).json({ message: "Cannot delete schedule", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// DRIVER WORKSPACE (ระบบสำหรับคนขับรถ)
function isDriverUser(req) {
    return String(req.user?.positionName || "").trim().toLowerCase() === "driver";
}

function hasAnyDriverPermission(req) {
    const p = req.user?.permissions || [];
    return ["/driver", "/driver/schedule", "/driver/trip", "/driver/profile"].some((x) => p.includes(x));
}

function requireAnyDriverPermission(req, res, next) {
    if (!hasAnyDriverPermission(req)) {
        return res.status(403).json({ message: "ไม่มีสิทธิ์เข้าใช้งานหน้าคนขับ" });
    }
    next();
}

// ค้นหา empId ของคนขับ (รองรับทั้งคนขับล็อกอินเอง หรือ Admin เลือกดูคนขับ)
async function resolveDriverEmpId(connection, req) {
    if (isDriverUser(req)) return req.user.empId;

    const requestedEmpId = String(req.query.empId || req.body?.empId || "").trim();
    if (!requestedEmpId) return null;

    const check = await connection.execute(
        `SELECT e.EMP_ID
         FROM EMPLOYEES e
         JOIN POSITIONS p ON p.POSITION_ID = e.POSITION_ID
         WHERE e.EMP_ID = :empId AND LOWER(TRIM(p.POSITION_NAME)) = 'driver'`,
        { empId: requestedEmpId },
        { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );

    return check.rows.length ? check.rows[0].EMP_ID : null;
}

// รายชื่อคนขับทั้งหมดสำหรับตัวเลือก
app.get("/api/driver/options", auth, requireAnyDriverPermission, async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        const result = await connection.execute(
            `SELECT e.EMP_ID AS EMPID, e.EMP_NAME AS EMPNAME, e.EMP_SURNAME AS EMPSURNAME
             FROM EMPLOYEES e
             JOIN POSITIONS p ON p.POSITION_ID = e.POSITION_ID
             WHERE LOWER(TRIM(p.POSITION_NAME)) = 'driver'
             ORDER BY e.EMP_NAME, e.EMP_SURNAME, e.EMP_ID`,
            [], { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        res.json(result.rows);
    } catch (error) {
        res.status(500).json({ message: "Cannot get driver options", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// หน้า Dashboard ภาพรวมของคนขับ
app.get("/api/driver/home", auth, requirePermission("/driver"), async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        const empId = await resolveDriverEmpId(connection, req);
        if (!empId) {
            return res.json({
                selectedDriver: null,
                nextSchedule: null,
                summary: { today: 0, waiting: 0, in_progress: 0, completed: 0 },
            });
        }

        const driverResult = await connection.execute(
            `SELECT e.EMP_ID, e.EMP_NAME, e.EMP_SURNAME, e.EMP_EMAIL, d.DEPT_NAME, p.POSITION_NAME
             FROM EMPLOYEES e
             LEFT JOIN DEPARTMENTS d ON d.DEPT_ID = e.DEPT_ID
             LEFT JOIN POSITIONS p ON p.POSITION_ID = e.POSITION_ID
             WHERE e.EMP_ID = :empId`,
            { empId }, { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );

        // ดึงงานถัดไปที่กำลังจะมาถึง
        const nextResult = await connection.execute(
            `SELECT * FROM (
               SELECT
                 s.SCHEDULE_ID, s.ROUTE_ID, r.ROUTE_NAME,
                 TO_CHAR(s.SCHEDULE_DATE, 'YYYY-MM-DD') AS SCHEDULE_DATE,
                 s.SCHEDULE_TIME, s.STATUS, s.VEHICLE_ID, v.LICENSE_PLATE,
                 vt.TYPE_NAME AS VEHICLE_TYPE, vt.SEATS
               FROM SCHEDULES s
               JOIN ROUTES r ON r.ROUTE_ID = s.ROUTE_ID
               JOIN VEHICLES v ON v.VEHICLE_ID = s.VEHICLE_ID
               JOIN VEHICLE_TYPES vt ON vt.VEHICLE_TYPE_ID = v.VEHICLE_TYPE_ID
               WHERE s.EMP_ID = :empId
                 AND s.STATUS IN ('waiting', 'in_progress')
                 AND s.SCHEDULE_DATE >= TRUNC(SYSDATE)
               ORDER BY s.SCHEDULE_DATE, s.SCHEDULE_TIME, s.SCHEDULE_ID
             ) WHERE ROWNUM = 1`,
            { empId }, { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );

        // ดึงสถิติสรุปงานของคนขับ
        const summaryResult = await connection.execute(
            `SELECT
               SUM(CASE WHEN TRUNC(SCHEDULE_DATE) = TRUNC(SYSDATE) AND STATUS <> 'cancelled' THEN 1 ELSE 0 END) AS TODAY,
               SUM(CASE WHEN STATUS = 'waiting' THEN 1 ELSE 0 END) AS WAITING,
               SUM(CASE WHEN STATUS = 'in_progress' THEN 1 ELSE 0 END) AS IN_PROGRESS,
               SUM(CASE WHEN STATUS = 'completed' THEN 1 ELSE 0 END) AS COMPLETED
             FROM SCHEDULES
             WHERE EMP_ID = :empId`,
            { empId }, { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );

        const row = summaryResult.rows[0] || {};
        res.json({
            selectedDriver: driverResult.rows[0] || null,
            nextSchedule: nextResult.rows[0] || null,
            summary: {
                today: row.TODAY || 0,
                waiting: row.WAITING || 0,
                in_progress: row.IN_PROGRESS || 0,
                completed: row.COMPLETED || 0,
            },
        });
    } catch (error) {
        console.error("GET DRIVER HOME ERROR:", error);
        res.status(500).json({ message: "Cannot get driver home", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// รายละเอียดการเดินทางของรอบรถที่คนขับได้รับมอบหมาย
app.get("/api/driver/schedules/:id", auth, requirePermission("/driver/trip"), async (req, res) => {
    const scheduleId = Number(req.params.id);
    if (!Number.isInteger(scheduleId)) {
        return res.status(400).json({ message: "รหัสรอบรถไม่ถูกต้อง" });
    }

    let connection;
    try {
        connection = await getConnection();
        const empId = await resolveDriverEmpId(connection, req);
        if (!empId) return res.status(400).json({ message: "กรุณาเลือกคนขับ" });

        const result = await connection.execute(
            `SELECT
               s.SCHEDULE_ID, s.EMP_ID, e.EMP_NAME, e.EMP_SURNAME, s.ROUTE_ID, r.ROUTE_NAME,
               TO_CHAR(s.SCHEDULE_DATE, 'YYYY-MM-DD') AS SCHEDULE_DATE, s.SCHEDULE_TIME, s.STATUS,
               s.VEHICLE_ID, v.LICENSE_PLATE, vt.TYPE_NAME AS VEHICLE_TYPE, vt.SEATS,
               NVL((
                 SELECT LISTAGG(st2.STOP_NAME, ' → ') WITHIN GROUP (ORDER BY rs2.STOP_ORDER)
                 FROM ROUTE_STOPS rs2
                 JOIN STOPS st2 ON st2.STOP_ID = rs2.STOP_ID
                 WHERE rs2.ROUTE_ID = s.ROUTE_ID
               ), '-') AS STOPS
             FROM SCHEDULES s
             JOIN EMPLOYEES e ON e.EMP_ID = s.EMP_ID
             JOIN ROUTES r ON r.ROUTE_ID = s.ROUTE_ID
             JOIN VEHICLES v ON v.VEHICLE_ID = s.VEHICLE_ID
             JOIN VEHICLE_TYPES vt ON vt.VEHICLE_TYPE_ID = v.VEHICLE_TYPE_ID
             WHERE s.SCHEDULE_ID = :scheduleId AND s.EMP_ID = :empId`,
            { scheduleId, empId }, { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ message: "ไม่พบรอบรถนี้สำหรับคนขับที่เลือก" });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error("GET DRIVER TRIP ERROR:", error);
        res.status(500).json({ message: "Cannot get driver trip", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// ตารางรอบรถทั้งหมดของคนขับ
app.get("/api/driver/schedules", auth, requirePermission("/driver/schedule"), async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        const empId = await resolveDriverEmpId(connection, req);
        if (!empId) return res.json([]);

        const result = await connection.execute(
            `SELECT
               s.SCHEDULE_ID, s.EMP_ID, e.EMP_NAME, e.EMP_SURNAME, s.ROUTE_ID, r.ROUTE_NAME,
               TO_CHAR(s.SCHEDULE_DATE, 'YYYY-MM-DD') AS SCHEDULE_DATE, s.SCHEDULE_TIME, s.STATUS,
               s.VEHICLE_ID, v.LICENSE_PLATE, vt.TYPE_NAME AS VEHICLE_TYPE, vt.SEATS,
               NVL((
                 SELECT LISTAGG(st2.STOP_NAME, ' → ') WITHIN GROUP (ORDER BY rs2.STOP_ORDER)
                 FROM ROUTE_STOPS rs2
                 JOIN STOPS st2 ON st2.STOP_ID = rs2.STOP_ID
                 WHERE rs2.ROUTE_ID = s.ROUTE_ID
               ), '-') AS STOPS
             FROM SCHEDULES s
             JOIN EMPLOYEES e ON e.EMP_ID = s.EMP_ID
             JOIN ROUTES r ON r.ROUTE_ID = s.ROUTE_ID
             JOIN VEHICLES v ON v.VEHICLE_ID = s.VEHICLE_ID
             JOIN VEHICLE_TYPES vt ON vt.VEHICLE_TYPE_ID = v.VEHICLE_TYPE_ID
             WHERE s.EMP_ID = :empId
             ORDER BY s.SCHEDULE_DATE DESC, s.SCHEDULE_TIME, s.SCHEDULE_ID`,
            { empId }, { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        res.json(result.rows);
    } catch (error) {
        console.error("GET DRIVER SCHEDULES ERROR:", error);
        res.status(500).json({ message: "Cannot get driver schedules", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// ดูโปรไฟล์พนักงานขับรถ
app.get("/api/driver/profile", auth, requirePermission("/driver/profile"), async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        let empId;

        if (String(req.user.positionName || "").trim().toLowerCase() === "driver") {
            empId = req.user.empId;
        } else {
            empId = String(req.query.empId || "").trim();
            if (!empId) return res.status(400).json({ message: "กรุณาเลือกคนขับ" });
        }

        const result = await connection.execute(
            `SELECT e.EMP_ID, e.EMP_NAME, e.EMP_SURNAME, e.EMP_EMAIL,
                    e.DEPT_ID, d.DEPT_NAME, e.POSITION_ID, p.POSITION_NAME
             FROM EMPLOYEES e
             LEFT JOIN DEPARTMENTS d ON d.DEPT_ID = e.DEPT_ID
             LEFT JOIN POSITIONS p ON p.POSITION_ID = e.POSITION_ID
             WHERE e.EMP_ID = :empId`,
            { empId }, { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ message: "ไม่พบข้อมูลพนักงาน" });
        }

        if (String(result.rows[0].POSITION_NAME || "").trim().toLowerCase() !== "driver") {
            return res.status(400).json({ message: "พนักงานที่เลือกไม่ใช่ Driver" });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error("GET /api/driver/profile ERROR:", error);
        res.status(500).json({ message: "Cannot get driver profile", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// อัปเดตสถานะรอบรถโดยคนขับ (เช่น เริ่มเดินรถ in_progress หรือ จบงาน completed)
app.patch("/api/driver/schedules/:id/status", auth, requirePermission("/driver/trip"), async (req, res) => {
    if (!isDriverUser(req)) {
        return res.status(403).json({ message: "ผู้ดูแลสามารถดูข้อมูลได้ แต่เริ่ม/จบงานแทนคนขับไม่ได้" });
    }

    const scheduleId = Number(req.params.id);
    const { status } = req.body;
    if (!Number.isInteger(scheduleId) || !["in_progress", "completed"].includes(status)) {
        return res.status(400).json({ message: "ข้อมูลสถานะไม่ถูกต้อง" });
    }

    let connection;
    try {
        connection = await getConnection();
        const current = await connection.execute(
            `SELECT STATUS FROM SCHEDULES WHERE SCHEDULE_ID = :scheduleId AND EMP_ID = :empId`,
            { scheduleId, empId: req.user.empId },
            { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );

        if (current.rows.length === 0) {
            return res.status(404).json({ message: "ไม่พบงานที่ได้รับมอบหมาย" });
        }

        const oldStatus = current.rows[0].STATUS;
        const validTransition =
            (oldStatus === "waiting" && status === "in_progress") ||
            (oldStatus === "in_progress" && status === "completed");

        if (!validTransition) {
            return res.status(400).json({
                message: oldStatus === "completed"
                    ? "งานนี้เสร็จสิ้นแล้ว"
                    : oldStatus === "cancelled"
                        ? "งานนี้ถูกยกเลิกแล้ว"
                        : "ไม่สามารถเปลี่ยนเป็นสถานะนี้ได้",
            });
        }

        await connection.execute(
            `UPDATE SCHEDULES SET STATUS = :status WHERE SCHEDULE_ID = :scheduleId AND EMP_ID = :empId`,
            { status, scheduleId, empId: req.user.empId },
            { autoCommit: true }
        );

        res.json({ message: status === "in_progress" ? "เริ่มเดินรถแล้ว" : "บันทึกว่างานเสร็จสิ้นแล้ว" });
    } catch (error) {
        console.error("UPDATE DRIVER STATUS ERROR:", error);
        res.status(500).json({ message: "Cannot update driver schedule status", error: error.message });
    } finally {
        await closeConnection(connection);
    }
});

// PASSENGER BOOKING & EVENTS MANAGEMENT
const passengerRead = requireAnyPermission('/bookings', '/passenger-events', '/dashboard');
const bookingStatuses = new Set(['booked', 'checked_in', 'cancelled', 'no_show']);
const eventTypes = new Set(['board', 'alight']);

function validId(value) { const n = Number(value); return Number.isSafeInteger(n) && n > 0 ? n : null; }

function dbWriteError(res, error, label) {
    console.error(label, error);
    if (error.errorNum === 2291) return res.status(400).json({ message: 'ไม่พบรอบรถหรือจุดจอดที่เลือก' });
    if (error.errorNum === 2292) return res.status(409).json({ message: 'ข้อมูลนี้มีรายการอื่นอ้างอิงอยู่ ไม่สามารถลบได้' });
    if (error.errorNum === 2290 || error.errorNum === 1400) return res.status(400).json({ message: 'ข้อมูลไม่ตรงตามเงื่อนไขฐานข้อมูล' });
    return res.status(500).json({ message: 'ไม่สามารถบันทึกข้อมูลได้ กรุณาตรวจสอบ Server' });
}

// ดึงข้อมูลอ้างอิง (รอบรถ/จุดจอด) สำหรับ Dropdown หน้าผู้โดยสาร
app.get('/api/passenger-reference', auth, passengerRead, async (req, res) => {
    let c;
    try {
        c = await getConnection();
        const [trips, stops] = await Promise.all([
            c.execute(`SELECT s.SCHEDULE_ID, TO_CHAR(s.SCHEDULE_DATE,'YYYY-MM-DD') AS SCHEDULE_DATE,
                s.SCHEDULE_TIME, r.ROUTE_NAME
                FROM SCHEDULES s JOIN ROUTES r ON r.ROUTE_ID=s.ROUTE_ID
                ORDER BY s.SCHEDULE_DATE DESC,s.SCHEDULE_TIME DESC,s.SCHEDULE_ID DESC`, [], { outFormat: oracledb.OUT_FORMAT_OBJECT }),
            c.execute(`SELECT STOP_ID, STOP_NAME FROM STOPS ORDER BY STOP_NAME`, [], { outFormat: oracledb.OUT_FORMAT_OBJECT })
        ]);
        res.json({ trips: trips.rows, stops: stops.rows });
    } catch (e) { console.error('passenger reference', e); res.status(500).json({ message: 'โหลดรายการรอบรถหรือจุดจอดไม่สำเร็จ' }); }
    finally { await closeConnection(c); }
});

// GET Bookings
app.get('/api/bookings', auth, requirePermission('/bookings'), async (req, res) => {
    let c; try {
        c = await getConnection();
        const r = await c.execute(`SELECT b.BOOKING_ID,b.SCHEDULE_ID,b.PASSENGER_NAME,b.BOOKING_STATUS,
            TO_CHAR(s.SCHEDULE_DATE,'YYYY-MM-DD') AS SCHEDULE_DATE,s.SCHEDULE_TIME,r.ROUTE_NAME
            FROM SHUTTLE_BOOKINGS b JOIN SCHEDULES s ON s.SCHEDULE_ID=b.SCHEDULE_ID
            JOIN ROUTES r ON r.ROUTE_ID=s.ROUTE_ID ORDER BY s.SCHEDULE_DATE DESC,b.BOOKING_ID DESC`, [], { outFormat: oracledb.OUT_FORMAT_OBJECT });
        res.json(r.rows);
    } catch (e) { console.error('GET bookings', e); res.status(500).json({ message: 'อ่านข้อมูลการจองไม่สำเร็จ' }); } finally { await closeConnection(c); }
});

// POST Booking
app.post('/api/bookings', auth, requirePermission('/bookings'), async (req, res) => {
    const scheduleId = validId(req.body?.scheduleId), passengerName = String(req.body?.passengerName ?? '').trim();
    const status = String(req.body?.status ?? 'booked').trim().toLowerCase();
    if (!scheduleId || !passengerName || passengerName.length > 150 || !bookingStatuses.has(status)) return res.status(400).json({ message: 'กรอกชื่อผู้โดยสาร รอบรถ และสถานะให้ถูกต้อง' });
    let c; try {
        c = await getConnection(); await c.execute(`INSERT INTO SHUTTLE_BOOKINGS (SCHEDULE_ID,PASSENGER_NAME,BOOKING_STATUS)
        VALUES (:scheduleId,:passengerName,:status)`, { scheduleId, passengerName, status }, { autoCommit: true }); res.status(201).json({ message: 'เพิ่มการจองสำเร็จ' });
    } catch (e) { dbWriteError(res, e, 'POST bookings'); } finally { await closeConnection(c); }
});

// PUT Booking
app.put('/api/bookings/:id', auth, requirePermission('/bookings'), async (req, res) => {
    const id = validId(req.params.id), scheduleId = validId(req.body?.scheduleId), passengerName = String(req.body?.passengerName ?? '').trim();
    const status = String(req.body?.status ?? '').trim().toLowerCase();
    if (!id || !scheduleId || !passengerName || passengerName.length > 150 || !bookingStatuses.has(status)) return res.status(400).json({ message: 'ข้อมูลการจองไม่ถูกต้อง' });
    let c; try {
        c = await getConnection(); const r = await c.execute(`UPDATE SHUTTLE_BOOKINGS SET SCHEDULE_ID=:scheduleId,PASSENGER_NAME=:passengerName,
        BOOKING_STATUS=:status WHERE BOOKING_ID=:id`, { id, scheduleId, passengerName, status }, { autoCommit: true });
        if (!r.rowsAffected) return res.status(404).json({ message: 'ไม่พบรายการจอง' }); res.json({ message: 'แก้ไขการจองสำเร็จ' });
    } catch (e) { dbWriteError(res, e, 'PUT bookings'); } finally { await closeConnection(c); }
});

// DELETE Booking
app.delete('/api/bookings/:id', auth, requirePermission('/bookings'), async (req, res) => {
    const id = validId(req.params.id); if (!id) return res.status(400).json({ message: 'รหัสไม่ถูกต้อง' });
    let c; try {
        c = await getConnection(); const r = await c.execute('DELETE FROM SHUTTLE_BOOKINGS WHERE BOOKING_ID=:id', { id }, { autoCommit: true });
        if (!r.rowsAffected) return res.status(404).json({ message: 'ไม่พบรายการจอง' }); res.json({ message: 'ลบการจองแล้ว' });
    } catch (e) { dbWriteError(res, e, 'DELETE bookings'); } finally { await closeConnection(c); }
});

// GET Passenger Events
app.get('/api/passenger-events', auth, requirePermission('/passenger-events'), async (req, res) => {
    let c; try {
        c = await getConnection(); const r = await c.execute(`SELECT e.EVENT_ID,e.SCHEDULE_ID,e.STOP_ID,e.EVENT_TYPE,e.PASSENGER_COUNT,
        st.STOP_NAME,TO_CHAR(s.SCHEDULE_DATE,'YYYY-MM-DD') AS SCHEDULE_DATE,s.SCHEDULE_TIME,r.ROUTE_NAME
        FROM PASSENGER_EVENTS e JOIN STOPS st ON st.STOP_ID=e.STOP_ID
        JOIN SCHEDULES s ON s.SCHEDULE_ID=e.SCHEDULE_ID JOIN ROUTES r ON r.ROUTE_ID=s.ROUTE_ID
        ORDER BY s.SCHEDULE_DATE DESC,e.EVENT_ID DESC`, [], { outFormat: oracledb.OUT_FORMAT_OBJECT }); res.json(r.rows);
    } catch (e) { console.error('GET passenger events', e); res.status(500).json({ message: 'อ่านข้อมูลขึ้นลงไม่สำเร็จ' }); } finally { await closeConnection(c); }
});

function eventPayload(body) {
    const scheduleId = validId(body?.scheduleId), stopId = validId(body?.stopId), count = validId(body?.count);
    const eventType = String(body?.eventType ?? '').trim().toLowerCase();
    return scheduleId && stopId && count && eventTypes.has(eventType) ? { scheduleId, stopId, count, eventType } : null;
}

// POST Passenger Events
app.post('/api/passenger-events', auth, requirePermission('/passenger-events'), async (req, res) => {
    const v = eventPayload(req.body); if (!v) return res.status(400).json({ message: 'กรุณาเลือกรอบรถ จุดจอด ประเภท และจำนวนให้ถูกต้อง' });
    let c; try {
        c = await getConnection(); await c.execute(`INSERT INTO PASSENGER_EVENTS (SCHEDULE_ID,STOP_ID,EVENT_TYPE,PASSENGER_COUNT)
      VALUES (:scheduleId,:stopId,:eventType,:count)`, v, { autoCommit: true }); res.status(201).json({ message: 'บันทึกผู้โดยสารสำเร็จ' });
    } catch (e) { dbWriteError(res, e, 'POST passenger events'); } finally { await closeConnection(c); }
});

// PUT Passenger Events
app.put('/api/passenger-events/:id', auth, requirePermission('/passenger-events'), async (req, res) => {
    const id = validId(req.params.id), v = eventPayload(req.body); if (!id || !v) return res.status(400).json({ message: 'ข้อมูลไม่ถูกต้อง' });
    let c; try {
        c = await getConnection(); const r = await c.execute(`UPDATE PASSENGER_EVENTS SET SCHEDULE_ID=:scheduleId,STOP_ID=:stopId,
      EVENT_TYPE=:eventType,PASSENGER_COUNT=:count WHERE EVENT_ID=:id`, { ...v, id }, { autoCommit: true });
        if (!r.rowsAffected) return res.status(404).json({ message: 'ไม่พบข้อมูล' }); res.json({ message: 'แก้ไขข้อมูลสำเร็จ' });
    } catch (e) { dbWriteError(res, e, 'PUT passenger events'); } finally { await closeConnection(c); }
});

// DELETE Passenger Events
app.delete('/api/passenger-events/:id', auth, requirePermission('/passenger-events'), async (req, res) => {
    const id = validId(req.params.id); if (!id) return res.status(400).json({ message: 'รหัสไม่ถูกต้อง' });
    let c; try {
        c = await getConnection(); const r = await c.execute('DELETE FROM PASSENGER_EVENTS WHERE EVENT_ID=:id', { id }, { autoCommit: true });
        if (!r.rowsAffected) return res.status(404).json({ message: 'ไม่พบข้อมูล' }); res.json({ message: 'ลบข้อมูลสำเร็จ' });
    } catch (e) { dbWriteError(res, e, 'DELETE passenger events'); } finally { await closeConnection(c); }
});

// DASHBOARD REPORTS
function dashboardDateRange(req) {
    const { from, to } = req.query;
    const pattern = /^\d{4}-\d{2}-\d{2}$/;
    const valid = (v) => pattern.test(v || "") && !Number.isNaN(Date.parse(v)) &&
        new Date(v).toISOString().slice(0, 10) === v;
    if (!valid(from) || !valid(to) || from > to) return null;
    return { fromDate: from, toDate: to };
}

// รายงาน 1: สถิติจำนวนผู้โดยสาร ขึ้น/ลง แยกตามจุดจอดและเดือน
app.get("/api/dashboard/report1", auth, requirePermission("/dashboard"), async (req, res) => {
    const year = Number(req.query.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return res.status(400).json({ message: "ปีไม่ถูกต้อง" });
    let connection;
    try {
        connection = await getConnection();
        const result = await connection.execute(`
            SELECT st.STOP_ID, st.STOP_NAME, EXTRACT(MONTH FROM s.SCHEDULE_DATE) AS MONTH_NO,
                   SUM(CASE WHEN pe.EVENT_TYPE = 'board' THEN pe.PASSENGER_COUNT ELSE 0 END) AS BOARDED,
                   SUM(CASE WHEN pe.EVENT_TYPE = 'alight' THEN pe.PASSENGER_COUNT ELSE 0 END) AS ALIGHTED
            FROM PASSENGER_EVENTS pe
            JOIN SCHEDULES s ON s.SCHEDULE_ID = pe.SCHEDULE_ID
            JOIN STOPS st ON st.STOP_ID = pe.STOP_ID
            WHERE s.SCHEDULE_DATE >= TO_DATE(:startDate,'YYYY-MM-DD')
              AND s.SCHEDULE_DATE < ADD_MONTHS(TO_DATE(:startDate,'YYYY-MM-DD'),12)
            GROUP BY st.STOP_ID, st.STOP_NAME, EXTRACT(MONTH FROM s.SCHEDULE_DATE)
            ORDER BY st.STOP_NAME, MONTH_NO`,
            { startDate: `${year}-01-01` }, { outFormat: oracledb.OUT_FORMAT_OBJECT });
        res.json({ year, rows: result.rows.map(r => ({ stopId: r.STOP_ID, stop: r.STOP_NAME, month: Number(r.MONTH_NO), boarded: Number(r.BOARDED), alighted: Number(r.ALIGHTED) })) });
    } catch (error) {
        console.error('Dashboard report1', error);
        res.status(500).json({ message: 'โหลดข้อมูลขึ้น-ลงรถไม่ได้ ตรวจสอบว่ารันแล้ว' });
    } finally { await closeConnection(connection); }
});

// รายงาน 3: สรุปพฤติกรรมการจองของผู้โดยสาร
app.get("/api/dashboard/report3", auth, requirePermission("/dashboard"), async (req, res) => {
    const dates = dashboardDateRange(req);
    if (!dates) return res.status(400).json({ message: 'กรุณาระบุช่วงวันที่ที่ถูกต้อง' });
    let connection;
    try {
        connection = await getConnection();
        const result = await connection.execute(`
            SELECT b.PASSENGER_NAME,
                   COUNT(*) AS TOTAL,
                   SUM(CASE WHEN b.BOOKING_STATUS = 'checked_in' THEN 1 ELSE 0 END) AS CHECKED_IN,
                   SUM(CASE WHEN b.BOOKING_STATUS = 'cancelled' THEN 1 ELSE 0 END) AS CANCELLED,
                   SUM(CASE WHEN b.BOOKING_STATUS = 'no_show' THEN 1 ELSE 0 END) AS NO_SHOW,
                   SUM(CASE WHEN b.BOOKING_STATUS = 'booked' THEN 1 ELSE 0 END) AS BOOKED
            FROM SHUTTLE_BOOKINGS b JOIN SCHEDULES s ON s.SCHEDULE_ID=b.SCHEDULE_ID
            WHERE s.SCHEDULE_DATE >= TO_DATE(:fromDate,'YYYY-MM-DD')
              AND s.SCHEDULE_DATE < TO_DATE(:toDate,'YYYY-MM-DD')+1
            GROUP BY b.PASSENGER_NAME ORDER BY TOTAL DESC,b.PASSENGER_NAME`,
            dates, { outFormat: oracledb.OUT_FORMAT_OBJECT });
        res.json({ users: result.rows.map(r => ({ name: r.PASSENGER_NAME, total: Number(r.TOTAL), checkedIn: Number(r.CHECKED_IN), cancelled: Number(r.CANCELLED), noShow: Number(r.NO_SHOW), booked: Number(r.BOOKED) })) });
    } catch (error) {
        console.error('Dashboard report3', error);
        res.status(500).json({ message: 'โหลดพฤติกรรมการจองไม่ได้ ตรวจสอบว่ารัน database_passengers.sql แล้ว' });
    } finally { await closeConnection(connection); }
});

// รายงาน 6: รายงานสถิติการรับงานของพนักงานขับรถ (แบ่งก่อน/หลัง 17:00 น.)
app.get("/api/dashboard/report6", auth, requirePermission("/dashboard"), async (req, res) => {
    const dates = dashboardDateRange(req);
    if (!dates) return res.status(400).json({ message: "กรุณาระบุช่วงวันที่ที่ถูกต้อง" });
    let connection;
    try {
        connection = await getConnection();
        const result = await connection.execute(`
            SELECT e.EMP_ID, e.EMP_NAME, e.EMP_SURNAME,
                   COUNT(s.SCHEDULE_ID) AS TOTAL,
                   SUM(CASE WHEN s.SCHEDULE_TIME < '17:00' THEN 1 ELSE 0 END) AS BEFORE_17,
                   SUM(CASE WHEN s.SCHEDULE_TIME >= '17:00' THEN 1 ELSE 0 END) AS AFTER_17
            FROM EMPLOYEES e
            JOIN POSITIONS p ON p.POSITION_ID = e.POSITION_ID
            LEFT JOIN SCHEDULES s
              ON s.EMP_ID = e.EMP_ID
             AND s.SCHEDULE_DATE >= TO_DATE(:fromDate,'YYYY-MM-DD')
             AND s.SCHEDULE_DATE < TO_DATE(:toDate,'YYYY-MM-DD') + 1
            WHERE LOWER(TRIM(p.POSITION_NAME)) = 'driver'
            GROUP BY e.EMP_ID, e.EMP_NAME, e.EMP_SURNAME
            ORDER BY TOTAL DESC, e.EMP_NAME, e.EMP_SURNAME`,
            dates, { outFormat: oracledb.OUT_FORMAT_OBJECT });
        res.json({
            drivers: result.rows.map(r => ({
                empId: r.EMP_ID, name: `${r.EMP_NAME} ${r.EMP_SURNAME}`.trim(),
                total: Number(r.TOTAL), before: Number(r.BEFORE_17), after: Number(r.AFTER_17)
            }))
        });
    } catch (error) {
        console.error("Dashboard report6", error);
        res.status(500).json({ message: "ไม่สามารถโหลดรายงานมอบหมายงาน" });
    } finally { await closeConnection(connection); }
});

// ตรวจสอบและสร้าง Master Data สำหรับหน้าจอ Driver Permission หากยังไม่มีใน DB
async function ensureDriverScreens() {
    let connection;
    const screens = [
        ["หน้าหลัก", "/driver"],
        ["ตารางงานคนขับ", "/driver/schedule"],
        ["รายละเอียดรอบคนขับ", "/driver/trip"],
        ["ข้อมูลส่วนตัว", "/driver/profile"],
    ];

    try {
        connection = await getConnection();
        for (const [name, path] of screens) {
            const found = await connection.execute(
                `SELECT SCREEN_ID FROM SCREENS WHERE SCREEN_PATH = :path`,
                { path },
                { outFormat: oracledb.OUT_FORMAT_OBJECT }
            );
            if (!found.rows.length) {
                const id = await nextId(connection, "SCREENS", "SCREEN_ID");
                await connection.execute(
                    `INSERT INTO SCREENS (SCREEN_ID, SCREEN_NAME, SCREEN_PATH) VALUES (:id, :name, :path)`,
                    { id, name, path }
                );
            }
        }
        await connection.commit();
        console.log("Driver permission screens are ready");
    } catch (error) {
        console.error("Cannot prepare driver permission screens:", error.message);
    } finally {
        await closeConnection(connection);
    }
}

// เริ่มต้นเตรียมข้อมูลแล้วรัน Server
ensureDriverScreens().finally(() => {
    app.listen(PORT, () => {
        console.log(`Server running on http://localhost:${PORT}`);
    });
});