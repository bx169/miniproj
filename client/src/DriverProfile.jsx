import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Swal from "sweetalert2";
import api from "./api";
import DriverSelector, {
  isCurrentUserDriver,
} from "./DriverSelector";
import "./Driver.css";

export default function DriverProfile() {
  const [params, setParams] = useSearchParams();

  const selected = params.get("empId") || "";

  const isDriver = isCurrentUserDriver();

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(false);

  // =====================================================
  // เลือกคนขับ
  // =====================================================
  const chooseDriver = (empId) => {
    const next = new URLSearchParams(params);

    if (empId) {
      next.set("empId", empId);
    } else {
      next.delete("empId");
    }

    setParams(next, {
      replace: true,
    });
  };

  // =====================================================
  // โหลดข้อมูลคนขับ
  // =====================================================
  
  const loadProfile = async () => {
    // Admin ยังไม่ได้เลือกคนขับ
    if (!isDriver && !selected) {
      setProfile(null);
      return;
    }

    try {
      setLoading(true);

      const response = await api.get(
        "/driver/profile",
        {
          params: selected
            ? {
                empId: selected,
              }
            : {},
        }
      );

      console.log(
        "DRIVER PROFILE:",
        response.data
      );

      setProfile(response.data);
    } catch (error) {
      console.error(
        "DRIVER PROFILE ERROR:",
        error.response?.data || error
      );

      setProfile(null);

      Swal.fire({
        icon: "error",
        title: "Error",

        // สำคัญ
        // ถ้า Server ส่ง Oracle Error มา
        // จะแสดง ORA-xxxxx จริง
        text:
          error.response?.data?.error ||
          error.response?.data?.message ||
          error.message,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, [selected, isDriver]);

  // =====================================================
  // ตัวอักษร Avatar
  // =====================================================
  const initials = profile
    ? `${profile.EMP_NAME?.[0] || ""}${
        profile.EMP_SURNAME?.[0] || ""
      }`
    : "DR";

  return (
    <div className="driver-page">

      {/* HEADER */}
      <div className="driver-top-row">
        <div>
          <div className="driver-kicker">
            DRIVER PROFILE
          </div>

          <h2 className="mb-1">
            ข้อมูลคนขับ
          </h2>

          <div className="text-muted">
            ข้อมูลพนักงานสำหรับงานเดินรถ
          </div>
        </div>

        {/* Driver ไม่ต้องเลือกตัวเอง
            Admin จะเห็น dropdown */}
        <DriverSelector
          value={selected}
          onChange={chooseDriver}
        />
      </div>

      {/* LOADING */}
      {loading ? (
        <div className="driver-panel driver-empty">
          กำลังโหลดข้อมูล...
        </div>
      ) : !profile ? (

        /* ยังไม่มีข้อมูล */
        <div className="driver-panel driver-empty">
          {isDriver
            ? "ไม่พบข้อมูลคนขับ"
            : "เลือกคนขับเพื่อดูข้อมูล"}
        </div>

      ) : (
        <div className="driver-profile-layout">

          {/* ===============================
              LEFT PROFILE CARD
          =============================== */}
          <div className="driver-profile-card">

            <div className="driver-avatar">
              {initials}
            </div>

            <h4>
              {profile.EMP_NAME}{" "}
              {profile.EMP_SURNAME}
            </h4>

            <div className="text-muted">
              {profile.POSITION_NAME ||
                "Driver"}
            </div>

            <span className="driver-profile-id">
              {profile.EMP_ID}
            </span>
          </div>


          {/* ===============================
              EMPLOYEE INFORMATION
          =============================== */}
          <div className="driver-panel p-4">
            <h5 className="mb-4">
              ข้อมูลพนักงาน
            </h5>
            <div className="driver-profile-grid">
              <div>
                <span>ชื่อ</span>
                <strong>
                  {profile.EMP_NAME || "-"}
                </strong>
              </div>
              <div>
                <span>นามสกุล</span>
                <strong>
                  {profile.EMP_SURNAME ||
                    "-"}
                </strong>
              </div>
              <div>
                <span>อีเมล</span>
                <strong>
                  {profile.EMP_EMAIL || "-"}
                </strong>
              </div>
              <div>
                <span>แผนก</span>
                <strong>
                  {profile.DEPT_NAME || "-"}
                </strong>
              </div>
              <div>
                <span>ตำแหน่ง</span>
                <strong>
                  {profile.POSITION_NAME ||
                    "-"}
                </strong>
              </div>
              <div>
                <span>รหัสพนักงาน</span>

                <strong>
                  {profile.EMP_ID || "-"}
                </strong>
              </div>

            </div>
          </div>
        </div>
      )}
    </div>
  );
}