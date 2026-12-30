import { useEffect, useState } from "react";
import api from "./api";

export function isCurrentUserDriver() {
  try {
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    return String(user?.positionName || "").trim().toLowerCase() === "driver";
  } catch {
    return false;
  }
}

export default function DriverSelector({ value, onChange }) {
  const [drivers, setDrivers] = useState([]);
  const isDriver = isCurrentUserDriver();

  useEffect(() => {
    if (isDriver) return;
    let alive = true;
    api.get("/driver/options").then((res) => {
      if (!alive) return;
      const rows = res.data || [];
      setDrivers(rows);
      if (!value && rows.length) onChange?.(rows[0].EMPID);
    }).catch(() => setDrivers([]));
    return () => { alive = false; };
  }, [isDriver]);

  if (isDriver) return null;

  return (
    <div className="driver-admin-selector">
      <label>ดูข้อมูลคนขับ</label>
      <select className="form-select" value={value || ""} onChange={(e) => onChange?.(e.target.value)}>
        <option value="">เลือกคนขับ</option>
        {drivers.map((d) => (
          <option key={d.EMPID} value={d.EMPID}>
            {d.EMPNAME} {d.EMPSURNAME} ({d.EMPID})
          </option>
        ))}
      </select>
    </div>
  );
}
