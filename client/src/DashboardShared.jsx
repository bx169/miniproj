import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import Swal from "sweetalert2";
import api from "./api";

export const COLORS = {
  total: "#2563eb",
  checkedIn: "#16a34a",
  cancelled: "#dc2626",
  noShow: "#f59e0b",
  before: "#2563eb",
  after: "#7c3aed",
  types: {
    "รถตู้": "#2563eb",
    "รถบัส": "#16a34a",
    "รถมินิบัส": "#f59e0b",
  },
};

export const defaultFrom = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-01`; })();
export const defaultTo = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; })();

export function DateRange({
  from,
  to,
  setFrom,
  setTo,
}) {
  return (
    <div className="dashboard-filters">
      <label>
        ตั้งแต่วันที่

        <input
          type="date"
          value={from}
          max={to}
          onChange={(e) =>
            e.target.value &&
            setFrom(e.target.value)
          }
        />
      </label>

      <label>
        ถึงวันที่

        <input
          type="date"
          value={to}
          min={from}
          onChange={(e) =>
            e.target.value &&
            setTo(e.target.value)
          }
        />
      </label>
    </div>
  );
}

export function Card({
  title,
  children,
}) {
  return (
    <section className="dashboard-card">
      {title && <h3>{title}</h3>}
      {children}
    </section>
  );
}

export function Stat({
  label,
  value,
  color,
}) {
  return (
    <div
      className="dashboard-stat"
      style={{
        borderTopColor: color,
      }}
    >
      <div className="dashboard-stat-value">
        {value}
      </div>

      <div className="dashboard-stat-label">
        {label}
      </div>
    </div>
  );
}

// ใช้ร่วมกับ Report 1 / 3 / 6

export function useDashboardData(
  reportNumber
) {
  const [from, setFrom] =
    useState(defaultFrom);

  const [to, setTo] =
    useState(defaultTo);

  const [report, setReport] =
    useState({
      routes: [],
      drivers: [],
      vehicles: [],
    });

  const [loading, setLoading] =
    useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let alive = true;
    let inFlight = false;

    async function load() {
      if (inFlight || document.hidden) return;
      inFlight = true;
      setLoading(true);

      try {
        const res = await api.get(
          `/dashboard/report${reportNumber}`,
          {
            params: {
              from,
              to,
            },
          }
        );

        if (alive) {
          setLoadError("");
          setReport((prev) => ({
            ...prev,
            ...res.data,
          }));
        }
      } catch (error) {
        console.error(
          `REPORT ${reportNumber} ERROR:`,
          error.response?.data || error
        );

        if (alive) {
          console.warn("ไม่สามารถโหลดข้อมูลรายงาน:", error.response?.data?.message || error.message);
          setLoadError(error.response?.data?.message || error.message);
        }
      } finally {
        inFlight = false;
        if (alive) setLoading(false);
      }
    }

    if (reportNumber) load();
    const timer = window.setInterval(load, 10000);
    const onVisible = () => { if (!document.hidden) load(); };
    window.addEventListener("focus", onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onVisible);
    };
  }, [from, to, reportNumber]);

  return {
    from,
    to,
    setFrom,
    setTo,
    report,
    loading,
    loadError,
  };
}

export function ReportHeader({
  number,
  title,
  loading,
}) {
  return (
    <div className="dashboard-heading">
      <div>
        <h1>
          รายงานที่ {number}: {title}
        </h1>

        <p>
          Dashboard ระบบรถรับส่ง
        </p>
      </div>

      <div className="dashboard-heading-actions">
        {loading && (
          <span className="dashboard-loading">กำลังโหลด...</span>
        )}
        <Link to="/dashboard" className="dashboard-back-button" aria-label="กลับไปหน้ารวม Dashboard">
          ← กลับไป Dashboard
        </Link>
      </div>
    </div>
  );
}