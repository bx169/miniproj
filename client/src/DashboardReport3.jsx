import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import {
  Card,
  COLORS,
  DateRange,
  ReportHeader,
  Stat,
  useDashboardData,
} from "./DashboardShared";
import "./Dashboard.css";

export default function DashboardReport3() {
  const { from, to, setFrom, setTo, report, loading, loadError } =
    useDashboardData(3);
  const users = report.users || [];

  const totals = useMemo(
    () =>
      users.reduce(
        (s, r) => ({
          total: s.total + Number(r.total || 0),
          checkedIn: s.checkedIn + Number(r.checkedIn || 0),
          cancelled: s.cancelled + Number(r.cancelled || 0),
          noShow: s.noShow + Number(r.noShow || 0),
          booked: s.booked + Number(r.booked || 0),
        }),
        { total: 0, checkedIn: 0, cancelled: 0, noShow: 0, booked: 0 }
      ),
    [users]
  );

  const pie = [
    { name: "ขึ้นรถจริง", value: totals.checkedIn, color: COLORS.checkedIn },
    { name: "ยกเลิก", value: totals.cancelled, color: COLORS.cancelled },
    { name: "No Show", value: totals.noShow, color: COLORS.noShow },
    { name: "ยังจองอยู่", value: totals.booked, color: COLORS.total },
  ].filter((x) => x.value > 0);

  return (
    <div className="dashboard-page">
      <ReportHeader
        number="3"
        title="พฤติกรรมผู้ใช้บริการ"
        loading={loading}
      />
      <DateRange
        from={from}
        to={to}
        setFrom={setFrom}
        setTo={setTo}
      />

      {loadError && (
        <div role="alert" style={{ color: "#b91c1c", marginBottom: 12 }}>
          {loadError}
        </div>
      )}

      <div className="dashboard-stats">
        <Stat
          label="การจองทั้งหมด"
          value={totals.total}
          color={COLORS.total}
        />
        <Stat
          label="ขึ้นรถจริง"
          value={totals.checkedIn}
          color={COLORS.checkedIn}
        />
        <Stat
          label="ยกเลิก"
          value={totals.cancelled}
          color={COLORS.cancelled}
        />
        <Stat
          label="No Show"
          value={totals.noShow}
          color={COLORS.noShow}
        />
      </div>

      <Card title="รายละเอียดแยกตามผู้ใช้">
        <div className="dashboard-table-wrap">
          <table>
            <thead>
              <tr>
                <th>ผู้ใช้</th>
                <th className="num">การจองทั้งหมด</th>
                <th className="num">ขึ้นรถจริง</th>
                <th className="num">ยกเลิก</th>
                <th className="num">No Show</th>
              </tr>
            </thead>
            <tbody>
              {users.map((r) => (
                <tr key={r.name}>
                  <td>{r.name}</td>
                  <td className="num">{r.total}</td>
                  <td className="num">{r.checkedIn}</td>
                  <td className="num">{r.cancelled}</td>
                  <td className="num">{r.noShow}</td>
                </tr>
              ))}
              {!users.length && (
                <tr>
                  <td className="empty" colSpan="5">
                    ไม่มีข้อมูลการจองในช่วงที่เลือก
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="dashboard-grid-2">
        <Card title="พฤติกรรมแยกตามผู้ใช้">
          <ResponsiveContainer width="100%" height={340}>
            <BarChart data={users}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Legend />
              <Bar dataKey="total" name="การจอง" fill={COLORS.total} />
              <Bar
                dataKey="checkedIn"
                name="ขึ้นรถจริง"
                fill={COLORS.checkedIn}
              />
              <Bar
                dataKey="cancelled"
                name="ยกเลิก"
                fill={COLORS.cancelled}
              />
              <Bar dataKey="noShow" name="No Show" fill={COLORS.noShow} />
            </BarChart>
          </ResponsiveContainer>
        </Card>

        <Card title="สัดส่วนสถานะการจอง">
          {pie.length ? (
            <ResponsiveContainer width="100%" height={340}>
              <PieChart>
                <Pie
                  data={pie}
                  dataKey="value"
                  nameKey="name"
                  outerRadius={105}
                  label
                >
                  {pie.map((p) => (
                    <Cell key={p.name} fill={p.color} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <p>ไม่มีข้อมูลในช่วงที่เลือก</p>
          )}
        </Card>
      </div>
    </div>
  );
}