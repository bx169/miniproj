import { useEffect, useState } from "react";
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

export default function DriverHome() {
  const [params, setParams] = useSearchParams();
  const selected = params.get("empId") || "";
  const isDriver = isCurrentUserDriver();
  const [data, setData] = useState({
    selectedDriver: null,
    nextSchedule: null,
    summary: { today: 0, waiting: 0, in_progress: 0, completed: 0 },
  });

  const user = JSON.parse(localStorage.getItem("user") || "{}");
  const permissions = JSON.parse(localStorage.getItem("permissions") || "[]");
  const canSchedule = permissions.includes("/driver/schedule");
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
    if (!isDriver && !selected) return;

    api
      .get("/driver/home", {
        params: selected ? { empId: selected } : {},
      })
      .then((r) => setData(r.data))
      .catch((e) =>
        Swal.fire("Error", e.response?.data?.message || e.message, "error")
      );
  }, [selected, isDriver]);

  const s = data.nextSchedule;
  const who = data.selectedDriver;
  const displayName = who
    ? `${who.EMP_NAME || ""} ${who.EMP_SURNAME || ""}`.trim()
    : user.empname || "คนขับ";
  const displayId = who?.EMP_ID || user.empId || "-";
  const q = selected ? `?empId=${encodeURIComponent(selected)}` : "";

  return (
    <div className="driver-page">
      <div className="driver-top-row">
        <div>
          <div className="driver-kicker">DRIVER HOME</div>
          <h2 className="mb-1">สวัสดี {displayName}</h2>
          <p className="text-muted mb-0">งานรอบถัดไปและสถานะงาน</p>
        </div>
        <DriverSelector value={selected} onChange={chooseDriver} />
      </div>

      <div className="driver-hero">
        <div>
          <span className="driver-hero-label">งานรอบถัดไป</span>
          <h3>{s?.SCHEDULE_TIME ? `${s.SCHEDULE_TIME} น.` : "ยังไม่มีรอบ"}</h3>
          <p>{s?.ROUTE_NAME || "ไม่มีงานที่กำลังจะถึง"}</p>
        </div>
        <div className="driver-id-box">
          <span>รหัสพนักงาน</span>
          <strong>{displayId}</strong>
        </div>
      </div>

      <div className="driver-summary-grid">
        <div className="driver-summary-card">
          <span>งานวันนี้</span>
          <strong>{data.summary.today || 0}</strong>
        </div>
        <div className="driver-summary-card">
          <span>รอเดินรถ</span>
          <strong>{data.summary.waiting || 0}</strong>
        </div>
        <div className="driver-summary-card">
          <span>กำลังเดินรถ</span>
          <strong>{data.summary.in_progress || 0}</strong>
        </div>
        <div className="driver-summary-card">
          <span>เสร็จสิ้น</span>
          <strong>{data.summary.completed || 0}</strong>
        </div>
      </div>

      <div className="driver-panel">
        <div className="driver-panel-head">
          <div>
            <h5 className="mb-1">รายละเอียดงานรอบถัดไป</h5>
            <div className="text-muted small">รอบที่ยังไม่เสร็จและใกล้ที่สุด</div>
          </div>
          {canSchedule && (
            <Link
              className="btn btn-outline-primary"
              to={`/driver/schedule${q}`}
            >
              ดูตารางงาน
            </Link>
          )}
        </div>

        {!s ? (
          <div className="driver-empty">ยังไม่มีงานรอบถัดไป</div>
        ) : (
          <div className="driver-job-list">
            <div className="driver-job-card">
              <div className="driver-job-main">
                <div className="driver-date-box">
                  <strong>{s.SCHEDULE_DATE}</strong>
                  <span>{s.SCHEDULE_TIME} น.</span>
                </div>
                <div className="driver-job-info">
                  <h5>{s.ROUTE_NAME}</h5>
                  <div className="driver-detail-row">
                    <b>สถานะ:</b> {label[s.STATUS] || s.STATUS}
                  </div>
                  <div className="driver-detail-row">
                    <b>รถ:</b> {s.LICENSE_PLATE} · {s.VEHICLE_TYPE}
                  </div>
                </div>
              </div>
              <div className="driver-actions">
                {canTrip && (
                  <Link
                    className="btn btn-primary"
                    to={`/driver/trip/${s.SCHEDULE_ID}${q}`}
                  >
                    ดูรายละเอียดรอบ
                  </Link>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}