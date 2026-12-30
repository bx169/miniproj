import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Swal from "sweetalert2";
import api from "./api";
import DriverSelector, { isCurrentUserDriver } from "./DriverSelector";
import "./Driver.css";

const label = {
  waiting: "รอเดินรถ",
  in_progress: "กำลังเดินรถ",
  completed: "เสร็จสิ้น",
  cancelled: "ยกเลิก",
};

const cls = {
  waiting: "driver-status waiting",
  in_progress: "driver-status in-progress",
  completed: "driver-status completed",
  cancelled: "driver-status cancelled",
};

export default function DriverSchedule() {
  const [params, setParams] = useSearchParams();
  const selected = params.get("empId") || "";
  const isDriver = isCurrentUserDriver();

  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);

  const permissions = JSON.parse(localStorage.getItem("permissions") || "[]");
  const canTrip = permissions.includes("/driver/trip");

  const chooseDriver = (empId) => {
    const next = new URLSearchParams(params);
    if (empId) {
      next.set("empId", empId);
    } else {
      next.delete("empId");
    }
    setParams(next, { replace: true });
  };

  useEffect(() => {
    if (!isDriver && !selected) {
      setRows([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    api
      .get("/driver/schedules", {
        params: selected ? { empId: selected } : {},
      })
      .then((r) => setRows(r.data || []))
      .catch((e) =>
        Swal.fire("Error", e.response?.data?.message || e.message, "error")
      )
      .finally(() => setLoading(false));
  }, [selected, isDriver]);

  const today = new Date().toISOString().slice(0, 10);

  const shown = useMemo(() => {
    if (filter === "today") {
      return rows.filter((x) => x.SCHEDULE_DATE === today);
    }
    if (filter === "upcoming") {
      return rows.filter(
        (x) =>
          x.SCHEDULE_DATE >= today &&
          ["waiting", "in_progress"].includes(x.STATUS)
      );
    }
    if (filter === "completed") {
      return rows.filter((x) => x.STATUS === "completed");
    }
    return rows;
  }, [rows, filter, today]);

  const q = selected ? `?empId=${encodeURIComponent(selected)}` : "";

  return (
    <div className="driver-page">
      <div className="driver-top-row">
        <div>
          <div className="driver-kicker">DRIVER SCHEDULE</div>
          <h2 className="mb-1">ตารางงาน</h2>
          <div className="text-muted">ดูรอบรถที่ได้รับมอบหมาย</div>
        </div>
        <DriverSelector value={selected} onChange={chooseDriver} />
      </div>

      <div className="driver-panel">
        <div className="driver-panel-head">
          <div>
            <h4 className="mb-1">รายการงาน</h4>
            <div className="text-muted small">
              {isDriver ? "แสดงเฉพาะงานของคุณ" : "แสดงงานของคนขับที่เลือก"}
            </div>
          </div>
          <select
            className="form-select driver-filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">ทั้งหมด</option>
            <option value="today">วันนี้</option>
            <option value="upcoming">งานที่กำลังจะถึง</option>
            <option value="completed">เสร็จสิ้น</option>
          </select>
        </div>

        {loading ? (
          <div className="driver-empty">กำลังโหลด...</div>
        ) : shown.length === 0 ? (
          <div className="driver-empty">ไม่มีงาน</div>
        ) : (
          <div className="driver-job-list">
            {shown.map((s) => (
              <div className="driver-job-card" key={s.SCHEDULE_ID}>
                <div className="driver-job-main">
                  <div className="driver-date-box">
                    <strong>{s.SCHEDULE_DATE}</strong>
                    <span>{s.SCHEDULE_TIME} น.</span>
                  </div>
                  <div className="driver-job-info">
                    <div className="d-flex gap-2 align-items-center">
                      <h5 className="mb-0">{s.ROUTE_NAME}</h5>
                      <span className={cls[s.STATUS] || "driver-status"}>
                        {label[s.STATUS] || s.STATUS}
                      </span>
                    </div>
                    <div className="driver-detail-row">
                      <b>รถ:</b> {s.LICENSE_PLATE} · {s.VEHICLE_TYPE}
                    </div>
                    <div className="driver-detail-row">
                      <b>จุดจอด:</b> {s.STOPS || "-"}
                    </div>
                  </div>
                </div>
                <div className="driver-actions">
                  {canTrip && (
                    <Link
                      className="btn btn-outline-primary"
                      to={`/driver/trip/${s.SCHEDULE_ID}${q}`}
                    >
                      รายละเอียด
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}