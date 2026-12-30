import { useEffect, useMemo, useState } from "react";
import Swal from "sweetalert2";
import api from "./api";

const bookingStatuses = [["booked","จองแล้ว"],["checked_in","ขึ้นรถแล้ว"],["cancelled","ยกเลิก"],["no_show","ไม่มาใช้บริการ"]];
const eventTypes = [["board","ขึ้นรถ"],["alight","ลงรถ"]];
const initialBooking = {scheduleId:"", passengerName:"",status:"booked"};
const initialEvent = {scheduleId:"",stopId:"",eventType:"board",count:1};
export default function PassengerManager({mode}) {
  const booking = mode === "bookings";
  const title = booking ? "จัดการการจอง" : "บันทึกผู้โดยสารขึ้น–ลง";
  const [rows,setRows] = useState([]);
  const [refs,setRefs] = useState({trips:[],stops:[]});
  const [form,setForm] = useState(booking ? initialBooking : initialEvent);
  const [editId,setEditId] = useState(null);
  const [search,setSearch] = useState("");
  const [busy,setBusy] = useState(false);
  const [showForm,setShowForm] = useState(false);
  const [error,setError] = useState("");
  const reload = async () => {
    const [data,lookups] = await Promise.all([api.get(`/${mode}`),api.get('/passenger-reference')]);
    setRows(data.data);setRefs(lookups.data);setError("");
  };
  useEffect(()=>{ let active=true;
    Promise.all([api.get(`/${mode}`),api.get('/passenger-reference')]).then(([a,b])=>{
      if(active){setRows(a.data);setRefs(b.data);setError("");}
    }).catch(e=>{if(active)setError(e.response?.data?.message||e.message);});
    return ()=>{active=false};
  },[mode]);
  const tripLabel = t => `${t.SCHEDULE_DATE} ${t.SCHEDULE_TIME} · ${t.ROUTE_NAME} (#${t.SCHEDULE_ID})`;
  const lookup = Object.fromEntries(refs.trips.map(t=>[String(t.SCHEDULE_ID),tripLabel(t)]));
  const filtered = useMemo(()=>rows.filter(row => Object.values(row).some(x=>String(x??'').toLocaleLowerCase().includes(search.toLocaleLowerCase().trim()))),[rows,search]);
  function begin(row) {
    setEditId(row ? (booking?row.BOOKING_ID:row.EVENT_ID) : null);
    setForm(row ? (booking ? {scheduleId:String(row.SCHEDULE_ID),passengerName:row.PASSENGER_NAME,status:row.BOOKING_STATUS} :
      {scheduleId:String(row.SCHEDULE_ID),stopId:String(row.STOP_ID),eventType:row.EVENT_TYPE,count:row.PASSENGER_COUNT})
      : {...(booking?initialBooking:initialEvent)});
    setShowForm(true);
  }
  async function submit(e) {
    e.preventDefault();setBusy(true);
    try {
      if(editId!==null) await api.put(`/${mode}/${editId}`,form);
      else await api.post(`/${mode}`,form);
      await reload();setShowForm(false);
      Swal.fire({icon:'success',title:'บันทึกสำเร็จ',timer:1100,showConfirmButton:false});
    } catch(e){Swal.fire('บันทึกไม่ได้',e.response?.data?.message||e.message,'error');}
    finally{setBusy(false);}
  }
  async function remove(id) {
    const ok=await Swal.fire({title:'ยืนยันการลบ?',icon:'warning',showCancelButton:true,confirmButtonText:'ลบ',cancelButtonText:'ยกเลิก'});
    if(!ok.isConfirmed)return;
    try{await api.delete(`/${mode}/${id}`);await reload();}catch(e){Swal.fire('ลบไม่ได้',e.response?.data?.message||e.message,'error');}
  }
  const select=(key,arr)=> <select className="form-select" required value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}>
    <option value="">กรุณาเลือก</option>{arr.map(([id,name])=><option value={id} key={id}>{name}</option>)}
  </select>;
  return <div className="container py-4">
    <div className="d-flex justify-content-between align-items-center mb-4"><h2 className="mb-0">{title}</h2>
      <button className="btn btn-primary" onClick={()=>begin(null)}>+ เพิ่มข้อมูล</button></div>
    {error && <div className="alert alert-danger">{error} — ตรวจสอบตารางและสิทธิ์ Oracle</div>}
    <div className="card shadow-sm border-0"><div className="card-body">
      <input className="form-control mb-3" placeholder="🔎 ค้นหาชื่อ วันที่ เวลา สถานะ จุดจอด..." value={search} onChange={e=>setSearch(e.target.value)}/>
      <div className="table-responsive"><table className="table table-hover align-middle"><thead className="table-light"><tr>
      <th>ID</th><th>รอบรถ</th>{booking?<><th>ผู้โดยสาร</th><th>สถานะ</th></>:<><th>จุดจอด</th><th>ประเภท</th><th>จำนวน</th></>}<th>จัดการ</th></tr></thead><tbody>
      {filtered.map(r=><tr key={booking?r.BOOKING_ID:r.EVENT_ID}><td>{booking?r.BOOKING_ID:r.EVENT_ID}</td>
        <td>{lookup[String(r.SCHEDULE_ID)] || `${r.SCHEDULE_DATE} ${r.SCHEDULE_TIME}`}</td>
        {booking?<><td>{r.PASSENGER_NAME}</td><td>{bookingStatuses.find(([k])=>k===r.BOOKING_STATUS)?.[1]||r.BOOKING_STATUS}</td></>
        :<><td>{r.STOP_NAME}</td><td>{eventTypes.find(([k])=>k===r.EVENT_TYPE)?.[1]||r.EVENT_TYPE}</td><td>{r.PASSENGER_COUNT}</td></>}
        <td className="text-nowrap"><button className="btn btn-warning btn-sm me-2" onClick={()=>begin(r)}>แก้ไข</button>
          <button className="btn btn-danger btn-sm" onClick={()=>remove(booking?r.BOOKING_ID:r.EVENT_ID)}>ลบ</button></td></tr>)}
      {!filtered.length&&<tr><td colSpan={booking?5:6} className="text-center text-muted py-4">ไม่มีข้อมูล</td></tr>}
      </tbody></table></div></div></div>
    {showForm&&<div className="modal d-block" tabIndex="-1" role="dialog" style={{background:'rgba(0,0,0,.5)'}}>
      <div className="modal-dialog modal-dialog-centered"><div className="modal-content"><form onSubmit={submit}>
        <div className="modal-header"><h5 className="modal-title">{editId!==null?'แก้ไข':'เพิ่ม'}{title}</h5>
          <button type="button" className="btn-close" onClick={()=>setShowForm(false)}/></div>
        <div className="modal-body">
          <label className="form-label">รอบรถ</label>{select('scheduleId',refs.trips.map(t=>[t.SCHEDULE_ID,tripLabel(t)]))}
          {booking?<><label className="form-label mt-3">ชื่อผู้โดยสาร</label>
            <input className="form-control" maxLength={150} required value={form.passengerName} onChange={e=>setForm({...form,passengerName:e.target.value})}/>
            <label className="form-label mt-3">สถานะการจอง</label>{select('status',bookingStatuses)}</>
          :<><label className="form-label mt-3">จุดจอด</label>{select('stopId',refs.stops.map(st=>[st.STOP_ID,st.STOP_NAME]))}
            <label className="form-label mt-3">ขึ้น / ลง</label>{select('eventType',eventTypes)}
            <label className="form-label mt-3">จำนวนผู้โดยสาร</label>
            <input type="number" min="1" step="1" className="form-control" required value={form.count} onChange={e=>setForm({...form,count:e.target.value})}/></>}
        </div><div className="modal-footer"><button type="button" className="btn btn-secondary" onClick={()=>setShowForm(false)}>ยกเลิก</button>
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy?'กำลังบันทึก...':'บันทึก'}</button></div>
      </form></div></div></div>}
  </div>;
}
