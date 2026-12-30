import { useEffect, useState } from "react";
import Swal from "sweetalert2";
import { Modal } from "bootstrap";
import api from "./api";
import "./Home.css";

const bangkokNow = () => new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 16);
const todayTH = () => bangkokNow().slice(0,10);
const nowTH = () => bangkokNow().slice(11,16);
const emptyForm = {
  routeId: "",
  scheduleDate: todayTH(),
  scheduleTime: "",
  empId: "",
  vehicleId: "",
  status: "waiting",
};

const statusLabel = {
  waiting: "รอเดินรถ",
  in_progress: "กำลังดำเนินการ",
  completed: "เสร็จสิ้น",
  cancelled: "ยกเลิก",
};

export default function Schedules() {
  const [searchTerm, setSearchTerm] = useState("");
  const [schedules, setSchedules] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editId, setEditId] = useState(null);
  const [filterDate, setFilterDate] = useState("");
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      const [scheduleRes, routeRes, driverRes, vehicleRes] = await Promise.all([
        api.get("/schedules"),
        api.get("/routes"),
        api.get("/drivers"),
        api.get("/vehicles"),
      ]);
      setSchedules(scheduleRes.data);
      setRoutes(routeRes.data);
      setDrivers(driverRes.data);
      setVehicles(vehicleRes.data.filter((v) => v.STATUS === "active"));
    } catch (error) {
      Swal.fire("Error", error.response?.data?.message || error.message, "error");
    }
  }

  useEffect(() => { load(); }, []);

  function openModal() {
    const el = document.getElementById("scheduleModal");
    if (el) Modal.getOrCreateInstance(el).show();
  }

  function closeModal() {
    const el = document.getElementById("scheduleModal");
    if (el) Modal.getInstance(el)?.hide();
  }

  function reset() {
    setEditId(null);
    setForm({ ...emptyForm, scheduleDate: todayTH() });
  }

  function handleAdd() { reset(); openModal(); }
  function change(e) { setForm({ ...form, [e.target.name]: e.target.value }); }

  function edit(item) {
    setEditId(item.SCHEDULE_ID);
    setForm({
      routeId: String(item.ROUTE_ID),
      scheduleDate: item.SCHEDULE_DATE,
      scheduleTime: item.SCHEDULE_TIME,
      empId: item.EMP_ID,
      vehicleId: String(item.VEHICLE_ID),
      status: item.STATUS || "waiting",
    });
    openModal();
  }

  async function save(e) {
    e.preventDefault();
    if (saving) return;
    const currentDate = todayTH();
    if (!editId && (form.scheduleDate < currentDate || (form.scheduleDate === currentDate && form.scheduleTime < nowTH()))) {
      return Swal.fire("วันเวลาไม่ถูกต้อง", "ไม่สามารถเพิ่มรอบรถย้อนหลังได้", "warning");
    }
    setSaving(true);
    try {
      if (editId) await api.put(`/schedules/${editId}`, form);
      else await api.post("/schedules", form);
      const wasEditing = Boolean(editId);
      closeModal();
      reset();
      await Swal.fire({
        icon: "success",
        title: wasEditing ? "แก้ไขรอบรถสำเร็จ" : "สร้างรอบรถและมอบหมายงานสำเร็จ",
        timer: 1200,
        showConfirmButton: false,
      });
      load();
    } catch (error) {
      Swal.fire("ไม่สามารถบันทึกได้", error.response?.data?.message || error.response?.data?.error || error.message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function remove(id) {
    const result = await Swal.fire({
      title: "ลบรอบรถ?",
      text: `ต้องการลบรอบรถ ID: ${id} ใช่หรือไม่?`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "ลบ",
      cancelButtonText: "ยกเลิก",
      confirmButtonColor: "#d33",
    });
    if (!result.isConfirmed) return;
    try {
      await api.delete(`/schedules/${id}`);
      await load();
      Swal.fire({ icon: "success", title: "ลบสำเร็จ", timer: 900, showConfirmButton: false });
    } catch (error) {
      Swal.fire("Error", error.response?.data?.message || error.message, "error");
    }
  }

  const shown = filterDate
    ? schedules.filter((s) => s.SCHEDULE_DATE === filterDate)
    : schedules;

  const filteredSchedules = shown.filter(s => [s.SCHEDULE_ID, s.SCHEDULE_DATE, s.SCHEDULE_TIME, s.EMP_ID, s.EMP_NAME, s.EMP_SURNAME, s.LICENSE_PLATE, s.STATUS, s.ROUTE_NAME].some(v => String(v ?? "").toLocaleLowerCase().includes(searchTerm.trim().toLocaleLowerCase())));
  const groupByRoute = routes.map(r => ({
    id: String(r.routeId),
    name: r.routeName,
    rows: filteredSchedules.filter(s => String(s.ROUTE_ID) === String(r.routeId)),
  }));

  const unknown = filteredSchedules.filter(s => !routes.some(r => String(r.routeId) === String(s.ROUTE_ID)));
  if (unknown.length) groupByRoute.push({id:"unknown", name:"เส้นทางที่ไม่พบข้อมูล",rows:unknown});

  return (
    <div className="container py-4">
      <div className="d-flex justify-content-between align-items-center mb-4 flex-wrap gap-2">
        <div>
          <h2 className="mb-1">จัดรอบรถและมอบหมายงาน</h2>
          <div className="text-muted">กำหนดวัน เวลา เส้นทาง คนขับ และรถสำหรับแต่ละรอบ</div>
        </div>
        <button className="btn btn-primary" onClick={handleAdd}>+ เพิ่มรอบรถ</button>
      </div>

      <div className="card shadow-sm mb-3">
        <div className="card-body d-flex align-items-end gap-2 flex-wrap">
          <div>
            <label className="form-label">กรองตามวันที่</label>
            <input type="date" className="form-control" value={filterDate} onChange={(e) => setFilterDate(e.target.value)} />
          </div>
        </div>
      </div>

      <div className="d-flex flex-column gap-3 mb-3">
        {groupByRoute.length === 0 && <div className="alert alert-secondary">ยังไม่มีเส้นทางเดินรถ</div>}
        {groupByRoute.map(group => (
          <div className="card shadow-sm" key={group.id}>
            <div className="card-header bg-light d-flex justify-content-between align-items-center">
              <strong>เส้นทาง: {group.name}</strong>
              <span className="badge text-bg-secondary">{group.rows.length} รอบ</span>
            </div>
            <div className="card-body">
              <div className="table-responsive">
                <table className="table table-bordered table-hover align-middle">
                  <thead className="table-light"><tr>
                    <th>วันที่</th><th>เวลา</th><th>คนขับ</th><th>รถ</th><th>สถานะ</th><th className="text-center">จัดการ</th>
                  </tr></thead>
                  <tbody>
                    {group.rows.length === 0 ? <tr><td colSpan="6" className="text-center text-muted py-3">ไม่มีรอบรถสำหรับเส้นทางนี้</td></tr>
                      : group.rows.map(s => <tr key={s.SCHEDULE_ID}>
                        <td>{s.SCHEDULE_DATE}</td><td>{s.SCHEDULE_TIME}</td>
                        <td>{s.EMPNAME} {s.EMPSURNAME}</td>
                        <td>{s.LICENSE_PLATE} ({s.VEHICLE_TYPE})</td>
                        <td>{statusLabel[s.STATUS] || s.STATUS}</td>
                        <td className="text-center text-nowrap">
                          <button className="btn btn-warning btn-sm me-2" onClick={() => edit(s)}>Edit</button>
                          <button className="btn btn-danger btn-sm" onClick={() => remove(s.SCHEDULE_ID)}>Delete</button>
                        </td>
                      </tr>)}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="modal fade" id="scheduleModal" tabIndex="-1" aria-hidden="true">
        <div className="modal-dialog modal-lg modal-dialog-centered">
          <div className="modal-content">
            <div className="modal-header">
              <h5 className="modal-title">{editId ? `แก้ไขรอบรถ (${editId})` : "เพิ่มรอบรถใหม่"}</h5>
              <button type="button" className="btn-close" data-bs-dismiss="modal" onClick={reset}></button>
            </div>
            <form onSubmit={save}>
              <div className="modal-body">
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label">วันที่เดินรถ</label>
                    <input type="date" className="form-control" name="scheduleDate" min={editId ? undefined : todayTH()} value={form.scheduleDate} onChange={change} required />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">เวลาออก</label>
                    <input type="time" className="form-control" name="scheduleTime" min={!editId && form.scheduleDate === todayTH() ? nowTH() : undefined} value={form.scheduleTime} onChange={change} required />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">เส้นทาง</label>
                    <select className="form-select" name="routeId" value={form.routeId} onChange={change} required>
                      <option value="">เลือกเส้นทาง</option>
                      {routes.map((r) => <option key={r.routeId} value={r.routeId}>{r.routeName} ({r.totalMinutes} นาที)</option>)}
                    </select>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">คนขับ</label>
                    <select className="form-select" name="empId" value={form.empId} onChange={change} required>
                      <option value="">เลือกคนขับ</option>
                      {drivers.map((d) => {
                        const occupied = schedules.some((item) =>
                          String(item.SCHEDULE_ID) !== String(editId) &&
                          ["waiting", "in_progress"].includes(item.STATUS) &&
                          item.SCHEDULE_DATE === form.scheduleDate &&
                          String(item.EMP_ID) === String(d.EMPID) &&
                          ((String(item.ROUTE_ID) === String(form.routeId)) ||
                           (item.SCHEDULE_TIME === form.scheduleTime && !!form.scheduleTime))
                        );
                        return <option key={d.EMPID} value={d.EMPID} disabled={occupied}>
                          {d.EMPNAME} {d.EMPSURNAME} ({d.EMPID}){occupied ? " — มีรอบรถแล้ว" : ""}
                        </option>;
                      })}
                    </select>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">รถ</label>
                    <select className="form-select" name="vehicleId" value={form.vehicleId} onChange={change} required>
                      <option value="">เลือกรถ</option>
                      {vehicles.map((v) => {
                        const occupied = schedules.some(item => String(item.SCHEDULE_ID) !== String(editId) && ["waiting", "in_progress"].includes(item.STATUS) &&
                          item.SCHEDULE_DATE === form.scheduleDate && item.SCHEDULE_TIME === form.scheduleTime &&
                          String(item.VEHICLE_ID) === String(v.VEHICLE_ID));
                        return <option key={v.VEHICLE_ID} value={v.VEHICLE_ID} disabled={occupied}>
                          {v.LICENSE_PLATE} - {v.TYPE_NAME} ({v.SEATS} ที่นั่ง){occupied ? " — มีงานเวลานี้" : ""}
                        </option>;
                      })}
                    </select>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">สถานะ</label>
                    <select className="form-select" name="status" value={form.status} onChange={change}>
                      <option value="waiting">รอเดินรถ</option>
                      <option value="in_progress">กำลังดำเนินการ</option>
                      <option value="completed">เสร็จสิ้น</option>
                      <option value="cancelled">ยกเลิก</option>
                    </select>
                  </div>
                </div>
                <div className="alert alert-info mt-3 mb-0">
                  ระบบจะป้องกันไม่ให้คนขับหรือรถคันเดียวกันถูกมอบหมายซ้ำในวันและเวลาเดียวกัน
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" data-bs-dismiss="modal" onClick={reset}>ยกเลิก</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "กำลังบันทึก..." : editId ? "บันทึกการแก้ไข" : "บันทึกรอบรถ"}</button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
