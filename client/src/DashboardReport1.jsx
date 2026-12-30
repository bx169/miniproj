import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import api from "./api";
import { Card, ReportHeader } from "./DashboardShared";
import "./Dashboard.css";

const MONTHS = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
];

export default function DashboardReport1() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    let working = false;

    const load = async () => {
      if (working || document.hidden) return;
      working = true;
      setLoading(true);

      try {
        const { data } = await api.get("/dashboard/report1", {
          params: { year },
        });
        if (alive) {
          setRows(data.rows || []);
          setError("");
        }
      } catch (e) {
        if (alive) {
          setError(e.response?.data?.message || e.message);
        }
      } finally {
        working = false;
        if (alive) setLoading(false);
      }
    };

    load();

    const timer = setInterval(load, 10000);
    window.addEventListener("focus", load);

    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [year]);

  const stops = useMemo(
    () => [...new Set(rows.map((r) => r.stop))],
    [rows]
  );

  const chartData = useMemo(
    () =>
      MONTHS.map((month, i) => {
        const selected = rows.filter((r) => Number(r.month) === i + 1);
        return {
          month,
          ขึ้นรถ: selected.reduce((n, r) => n + Number(r.boarded || 0), 0),
          ลงรถ: selected.reduce((n, r) => n + Number(r.alighted || 0), 0),
        };
      }),
    [rows]
  );

  return (
    <div className="dashboard-page">
      <ReportHeader
        number="1"
        title="ผู้โดยสารขึ้นและลงรถรายปี"
        loading={loading}
      />

      <div className="dashboard-filters">
        <label>
          เลือกปี พ.ศ.{" "}
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
          >
            {Array.from({ length: 7 }, (_, i) => new Date().getFullYear() - 5 + i).map(
              (y) => (
                <option value={y} key={y}>
                  {y + 543}
                </option>
              )
            )}
          </select>
        </label>
      </div>

      {error && (
        <div role="alert" style={{ color: "#b91c1c", marginBottom: 12 }}>
          {error}
        </div>
      )}

      <Card title={`ผู้โดยสารขึ้น–ลงรายเดือน ปี ${year + 543}`}>
        <ResponsiveContainer width="100%" height={330}>
          <BarChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="month" />
            <YAxis allowDecimals={false} />
            <Tooltip />
            <Legend />
            <Bar dataKey="ขึ้นรถ" fill="#2563eb" />
            <Bar dataKey="ลงรถ" fill="#f59e0b" />
          </BarChart>
        </ResponsiveContainer>
      </Card>

      <Card title="สรุปแยกตามจุดจอด">
        <div className="dashboard-table-wrap">
          <table>
            <thead>
              <tr>
                <th>จุดจอด</th>
                <th className="num">ขึ้นรถ</th>
                <th className="num">ลงรถ</th>
              </tr>
            </thead>
            <tbody>
              {stops.map((stop) => {
                const matched = rows.filter((r) => r.stop === stop);
                return (
                  <tr key={stop}>
                    <td>{stop}</td>
                    <td className="num">
                      {matched.reduce((n, r) => n + Number(r.boarded || 0), 0)}
                    </td>
                    <td className="num">
                      {matched.reduce((n, r) => n + Number(r.alighted || 0), 0)}
                    </td>
                  </tr>
                );
              })}
              {!stops.length && (
                <tr>
                  <td className="empty" colSpan="3">
                    ไม่มีข้อมูลผู้โดยสารในปีที่เลือก
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}