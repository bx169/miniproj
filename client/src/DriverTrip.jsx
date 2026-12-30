import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import Swal from "sweetalert2";
import api from "./api";
import { isCurrentUserDriver } from "./DriverSelector";
import "./Driver.css";

const label = {
  waiting: "รอเดินรถ",
  in_progress: "กำลังเดินรถ",
  completed: "เสร็จสิ้น",
  cancelled: "ยกเลิก",
};

export default function DriverTrip() {
  const { id } = useParams();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const selected = params.get("empId") || "";
  const isDriver = isCurrentUserDriver();
  const [s, setS] = useState(null);

  const q = selected ? `?empId=${encodeURIComponent(selected)}` : "";

  const load = () =>
    api
      .get(`/driver/schedules/${id}`, {
        params: selected ? { empId: selected } : {},
      })
      .then((r) => setS(r.data))
      .catch((e) => {
        Swal.fire(
          "Error",
          e.response?.data?.message || e.message,
          "error"
        );
        nav(`/driver/schedule${q}`);
      });

  useEffect(() => {
    load();
  }, [id, selected]);

  async function change(status) {
    const text = status === "in_progress" ? "เริ่มงาน" : "จบงาน";
    const ok = await Swal.fire({
      title: `${text}?`,
      icon: "question",
      showCancelButton: true,
      confirmButtonText: text,
      cancelButtonText: "ยกเลิก",
    });

    if (!ok.isConfirmed) return;

    try {
      await api.patch(`/driver/schedules/${id}/status`, { status });
      await load();
      Swal.fire({
        icon: "success",
        title: "บันทึกสำเร็จ",
        timer: 900,
        showConfirmButton: false,
      });
    } catch (e) {
      Swal.fire(
        "ไม่สำเร็จ",
        e.response?.data?.message || e.message,
        "error"
      );
    }
  }

  if (!s) return <div className="driver-empty">กำลังโหลด...</div>;

  return (
    <div className="driver-page">
      <div className="driver-panel">
        <div className="driver-panel-head">
          <div>
            <div className="driver-kicker">TRIP DETAIL</div>
            <h4 className="mb-1">รายละเอียดรอบ #{s.SCHEDULE_ID}</h4>
            <div className="text-muted small">
              {s.SCHEDULE_DATE} เวลา {s.SCHEDULE_TIME} น.
            </div>
          </div>
          <Link
            className="btn btn-outline-secondary"
            to={`/driver/schedule${q}`}
          >
            กลับตารางงาน
          </Link>
        </div>

        <div className="p-4">
          <div className="driver-trip-title">
            <div>
              <span className="text-muted small">เส้นทาง</span>
              <h3>{s.ROUTE_NAME}</h3>
            </div>
            <span
              className={`driver-status ${
                s.STATUS === "in_progress" ? "in-progress" : s.STATUS
              }`}
            >
              {label[s.STATUS] || s.STATUS}
            </span>
          </div>

          <div className="driver-trip-grid">
            <div>
              <span>คนขับ</span>
              <strong>
                {s.EMP_NAME} {s.EMP_SURNAME}
              </strong>
            </div>
            <div>
              <span>รถ</span>
              <strong>{s.LICENSE_PLATE}</strong>
            </div>
            <div>
              <span>ประเภทรถ</span>
              <strong>{s.VEHICLE_TYPE}</strong>
            </div>
            <div>
              <span>ที่นั่ง</span>
              <strong>{s.SEATS}</strong>
            </div>
          </div>

          <div className="driver-route-box">
            <span>จุดจอด</span>
            <p>{s.STOPS || "-"}</p>
          </div>

          <div className="mt-4">
            {isDriver && s.STATUS === "waiting" && (
              <button
                className="btn btn-primary"
                onClick={() => change("in_progress")}
              >
                เริ่มงาน
              </button>
            )}

            {isDriver && s.STATUS === "in_progress" && (
              <button
                className="btn btn-success"
                onClick={() => change("completed")}
              >
                จบงาน
              </button>
            )}

            {!isDriver && (
              <span className="text-muted">
                โหมดดูข้อมูล: เฉพาะคนขับเจ้าของรอบเท่านั้นที่เริ่มหรือจบงานได้
              </span>
            )}

            {isDriver &&
              !["waiting", "in_progress"].includes(s.STATUS) && (
                <span className="text-muted">
                  รอบนี้ไม่มีรายการที่ต้องดำเนินการ
                </span>
              )}
          </div>
        </div>
      </div>
    </div>
  );
}