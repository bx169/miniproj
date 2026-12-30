import { useEffect, useState } from "react";
import Swal from "sweetalert2";
import { Modal } from "bootstrap";
import api from "./api"; // Axios Instance สำหรับดึงข้อมูลจาก Back-end API
import "./Home.css";

// กำหนดค่าเริ่มต้นของฟอร์มพนักงาน
const emptyForm = {
  empname: "",
  empsurname: "",
  empemail: "",
  emppassword: "",
  deptId: "",
  positionId: "",
};

export default function Employee() {

  // STATE MANAGEMENT
  const [employees, setEmployees] = useState([]);     // เก็บรายการพนักงานทั้งหมด
  const [departments, setDepartments] = useState([]); // เก็บรายการแผนก (สำหรับ Dropdown)
  const [positions, setPositions] = useState([]);     // เก็บรายการตำแหน่ง (สำหรับ Dropdown)
  const [form, setForm] = useState(emptyForm);        // เก็บข้อมูลใน Form สำหรับเพิ่ม/แก้ไข
  const [editId, setEditId] = useState(null);         // เก็บ EMPID ที่กำลังแก้ไข (ถ้าเป็น null แปลว่าเพิ่มใหม่)
  const [searchTerm, setSearchTerm] = useState("");   // เก็บข้อความที่ใช้ค้นหาพนักงาน

  // โหลดข้อมูลพนักงาน แผนก และตำแหน่ง จาก Back-end
  async function load() {
    try {
      const [emp, dept, pos] = await Promise.all([
        api.get("/employees"),
        api.get("/departments"),
        api.get("/positions"),
      ]);

      setEmployees(emp.data);
      setDepartments(dept.data);
      setPositions(pos.data);
    } catch (error) {
      // แสดงข้อความแจ้งเตือนเมื่อดึงข้อมูลไม่สำเร็จ
      Swal.fire(
        "Error",
        error.response?.data?.message || error.message,
        "error"
      );
    }
  }

  // เรียกใช้ load() เมื่อ Component แสดงผลครั้งแรก (Mounting)
  useEffect(() => {
    load();
  }, []);

  // จัดการการพิมพ์เปลี่ยนค่าใน Form
  function change(e) {
    setForm({
      ...form,
      [e.target.name]: e.target.value,
    });
  }

  // ฟังก์ชันเปิด Bootstrap Modal
  function openModal() {
    const modalElement = document.getElementById("employeeModal");
    if (modalElement) {
      const modal = Modal.getOrCreateInstance(modalElement);
      modal.show();
    }
  }

  // ฟังก์ชันปิด Bootstrap Modal
  function closeModal() {
    const modalElement = document.getElementById("employeeModal");
    if (modalElement) {
      const modal = Modal.getInstance(modalElement);
      if (modal) {
        modal.hide();
      }
    }
  }

  // ปุ่มกด "+ เพิ่มพนักงาน"
  function handleAdd() {
    reset();     // เคลียร์ค่าใน Form
    openModal(); // เปิด Modal
  }

  // ปุ่มกด "Edit" แก้ไขพนักงาน
  function edit(emp) {
    // กำหนด ID พนักงานที่จะแก้ไข
    setEditId(emp.EMPID);

    // นำข้อมูลพนักงานที่เลือกมาใส่ใน Form (เว้น password ไว้)
    setForm({
      empname: emp.EMPNAME || "",
      empsurname: emp.EMPSURNAME || "",
      empemail: emp.EMPEMAIL || "",
      emppassword: "",
      deptId: emp.DEPT_ID || "",
      positionId: emp.POSITION_ID || "",
    });

    openModal();
  }

  // Reset Form และสถานะการแก้ไข
  function reset() {
    setEditId(null);
    setForm(emptyForm);
  }

  // บันทึกข้อมูล (รองรับทั้ง เพิ่มใหม่ POST และ แก้ไข PUT)
  async function save(e) {
    e.preventDefault(); // ป้องกันการ Refresh หน้าจอเมื่อ Submit Form

    try {
      if (editId) {
        // หากมี editId ให้ยิง API แก้ไข (PUT)
        await api.put(`/employees/${editId}`, form);
      } else {
        // หากไม่มี editId ให้ยิง API เพิ่มใหม่ (POST)
        await api.post("/employees", form);
      }

      const editing = Boolean(editId);

      closeModal(); // ปิด Modal
      reset();      // เคลียร์ Form

      // แสดงป๊อปอัพแจ้งเตือนสำเร็จ
      await Swal.fire({
        icon: "success",
        title: editing ? "แก้ไขสำเร็จ" : "เพิ่มสำเร็จ",
        timer: 1500,
        showConfirmButton: false,
      });

      load(); // โหลดข้อมูลพนักงานใหม่เพื่ออัปเดตตาราง
    } catch (error) {
      Swal.fire(
        "Error",
        error.response?.data?.message || error.message,
        "error"
      );
    }
  }

  // ลบพนักงาน (DELETE)
  async function remove(id) {
    const displayId = String(id || "").toUpperCase();

    // แสดง Confirm Dialog ยืนยันการลบ
    const result = await Swal.fire({
      title: "ลบพนักงาน?",
      text: `คุณต้องการลบพนักงานรหัส ${displayId} ใช่หรือไม่?`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "ลบ",
      cancelButtonText: "ยกเลิก",
      confirmButtonColor: "#d33",
    });

    // ถ้าผู้ใช้กด ยกเลิก ให้หยุดการทำงาน
    if (!result.isConfirmed) {
      return;
    }

    try {
      // ส่งคำขอลบไปยัง Back-end
      await api.delete(`/employees/${id}`);

      load(); // โหลดข้อมูลใหม่หลังจากลบสำเร็จ

      Swal.fire({
        icon: "success",
        title: "ลบสำเร็จ",
        timer: 1000,
        showConfirmButton: false,
      });
    } catch (error) {
      Swal.fire(
        "Error",
        error.response?.data?.message || error.message,
        "error"
      );
    }
  }

  // กรองค้นหาพนักงาน (Client-side Search Filter)
  const filteredEmployees = employees.filter((e) => {
    const term = searchTerm.toLowerCase().trim();

    // ถ้าไม่ได้พิมพ์ช่องค้นหา ให้แสดงพนักงานทั้งหมด
    if (!term) {
      return true;
    }

    // ค้นหาจาก รหัส, ชื่อ, นามสกุล, อีเมล, แผนก หรือตำแหน่ง
    return (
      e.EMPID?.toString().toLowerCase().includes(term) ||
      e.EMPNAME?.toLowerCase().includes(term) ||
      e.EMPSURNAME?.toLowerCase().includes(term) ||
      e.EMPEMAIL?.toLowerCase().includes(term) ||
      e.DEPT_NAME?.toLowerCase().includes(term) ||
      e.POSITION_NAME?.toLowerCase().includes(term)
    );
  });

  return (
    <div className="container py-4">

      {/* =================================================
          HEADER SECTION (หัวข้อ และ ปุ่มเพิ่มพนักงาน)
      ================================================= */}
      <div className="d-flex justify-content-between align-items-center mb-4">
        <h2>Employee Management</h2>

        <button className="btn btn-primary" onClick={handleAdd}>
          + เพิ่มพนักงาน
        </button>
      </div>

      {/* =================================================
          EMPLOYEE TABLE SECTION (ตารางแสดงข้อมูลพนักงาน)
      ================================================= */}
      <div className="card shadow-sm">
        <div className="card-body">

          {/* ช่องค้นหา */}
          <div className="d-flex justify-content-between align-items-center mb-3">
            <h5 className="card-title m-0">รายการพนักงาน</h5>

            <div style={{ width: "300px" }}>
              <input
                type="text"
                className="form-control"
                placeholder="ค้นหา (รหัส, ชื่อ, แผนก, ตำแหน่ง)..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          {/* ตารางข้อมูล */}
          <div className="table-responsive">
            <table className="table table-bordered table-hover align-middle">
              <thead className="table-light">
                <tr>
                  <th>ID</th>
                  <th>ชื่อ</th>
                  <th>นามสกุล</th>
                  <th>Email</th>
                  <th>Department</th>
                  <th>Position</th>
                  <th className="text-center">จัดการ</th>
                </tr>
              </thead>

              <tbody>
                {filteredEmployees.length === 0 ? (
                  /* แสดงข้อความเมื่อไม่พบข้อมูล */
                  <tr>
                    <td colSpan="7" className="text-center text-muted py-3">
                      {searchTerm
                        ? "ไม่พบข้อมูลพนักงานที่ตรงกับการค้นหา"
                        : "ไม่มีข้อมูลพนักงาน"}
                    </td>
                  </tr>
                ) : (
                  /* แสดงรายการพนักงาน */
                  filteredEmployees.map((e) => (
                    <tr key={e.EMPID}>
                      {/* แสดง รหัสพนักงาน เป็นตัวพิมพ์ใหญ่ */}
                      <td>{String(e.EMPID || "").toUpperCase()}</td>
                      <td>{e.EMPNAME}</td>
                      <td>{e.EMPSURNAME}</td>
                      <td>{e.EMPEMAIL}</td>
                      <td>{e.DEPT_NAME}</td>
                      <td>{e.POSITION_NAME}</td>

                      {/* ปุ่มจัดการ Edit / Delete */}
                      <td className="text-center">
                        <button
                          className="btn btn-warning btn-sm me-2"
                          onClick={() => edit(e)}
                        >
                          Edit
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => remove(e.EMPID)}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

        </div>
      </div>

      {/* =================================================
          ADD / EDIT MODAL SECTION (หน้าต่างกรอกข้อมูล)
      ================================================= */}
      <div
        className="modal fade"
        id="employeeModal"
        tabIndex="-1"
        aria-hidden="true"
      >
        <div className="modal-dialog modal-lg modal-dialog-centered">
          <div className="modal-content">

            {/* Modal Header */}
            <div className="modal-header">
              <h5 className="modal-title">
                {editId
                  ? `แก้ไขข้อมูลพนักงาน (${String(editId).toUpperCase()})`
                  : "เพิ่มพนักงานใหม่"}
              </h5>
              <button
                type="button"
                className="btn-close"
                data-bs-dismiss="modal"
                aria-label="Close"
                onClick={reset}
              />
            </div>

            {/* Modal Body / Form */}
            <form onSubmit={save}>
              <div className="modal-body">
                <div className="row g-3">

                  {/* ชื่อ */}
                  <div className="col-md-6">
                    <label className="form-label">ชื่อ</label>
                    <input
                      className="form-control"
                      name="empname"
                      value={form.empname}
                      onChange={change}
                      required
                    />
                  </div>

                  {/* นามสกุล */}
                  <div className="col-md-6">
                    <label className="form-label">นามสกุล</label>
                    <input
                      className="form-control"
                      name="empsurname"
                      value={form.empsurname}
                      onChange={change}
                      required
                    />
                  </div>

                  {/* Email */}
                  <div className="col-md-6">
                    <label className="form-label">Email</label>
                    <input
                      type="email"
                      className="form-control"
                      name="empemail"
                      value={form.empemail}
                      onChange={change}
                      required
                    />
                  </div>

                  {/* Password */}
                  <div className="col-md-6">
                    <label className="form-label">
                      Password
                      {editId && " (เว้นว่างไว้หากไม่ต้องการเปลี่ยน)"}
                    </label>
                    <input
                      type="password"
                      className="form-control"
                      name="emppassword"
                      value={form.emppassword}
                      onChange={change}
                      required={!editId} // บังคับกรอกรหัสผ่านเฉพาะตอนเพิ่มพนักงานใหม่เท่านั้น
                    />
                  </div>

                  {/* เลือกแผนก (Department Dropdown) */}
                  <div className="col-md-6">
                    <label className="form-label">Department</label>
                    <select
                      className="form-select"
                      name="deptId"
                      value={form.deptId}
                      onChange={change}
                      required
                    >
                      <option value="">เลือกแผนก</option>
                      {departments.map((d) => (
                        <option key={d.DEPT_ID} value={d.DEPT_ID}>
                          {d.DEPT_NAME}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* เลือกตำแหน่ง (Position Dropdown) */}
                  <div className="col-md-6">
                    <label className="form-label">Position</label>
                    <select
                      className="form-select"
                      name="positionId"
                      value={form.positionId}
                      onChange={change}
                      required
                    >
                      <option value="">เลือกตำแหน่ง</option>
                      {positions.map((p) => (
                        <option key={p.POSITION_ID} value={p.POSITION_ID}>
                          {p.POSITION_NAME}
                        </option>
                      ))}
                    </select>
                  </div>

                </div>
              </div>

              {/* Modal Footer (ปุ่มกดยกเลิก/บันทึก) */}
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  data-bs-dismiss="modal"
                  onClick={reset}
                >
                  ยกเลิก
                </button>
                <button type="submit" className="btn btn-primary">
                  {editId ? "บันทึกการแก้ไข" : "บันทึกข้อมูล"}
                </button>
              </div>
            </form>

          </div>
        </div>
      </div>

    </div>
  );
}