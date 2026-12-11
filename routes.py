from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from shared.auth import get_current_user, require_role
from shared.database import UPLOADS_DIR, db_session
from shared.ws_hub import hub

router = APIRouter(prefix="/api/student", tags=["student"])


@router.get("/sessions")
def list_student_sessions(scope: str = "all", user=Depends(require_role("student"))):
    """List sessions for the student. Matches classroom & speciality first, with optional filter."""
    classroom = user.get("classroom", "")
    speciality = user.get("speciality", "")

    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT s.*, u.first_name AS teacher_first_name, u.last_name AS teacher_last_name
            FROM sessions s
            JOIN users u ON u.id = s.teacher_id
            ORDER BY
                CASE s.status WHEN 'live' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END,
                s.id DESC
            """
        ).fetchall()

    sessions = []
    for r in rows:
        item = dict(r)
        is_my_class = (
            item["classroom"].lower() == classroom.lower()
            and item["speciality"].lower() == speciality.lower()
        )
        if scope == "mine" and not is_my_class:
            continue
        item["is_my_class"] = is_my_class
        item["viewer_count"] = hub.get_viewer_count(item["id"])
        item["broadcaster_streaming"] = hub.is_broadcaster_streaming(item["id"])
        item["teacher_name"] = f"{item['teacher_first_name']} {item['teacher_last_name']}"
        sessions.append(item)

    status_order = {"live": 0, "scheduled": 1, "ended": 2}
    sessions.sort(key=lambda s: (status_order.get(s["status"], 9), 0 if s["is_my_class"] else 1, -s["id"]))
    return {"sessions": sessions}


@router.get("/sessions/{session_id}")
def get_student_session_detail(session_id: int, user=Depends(require_role("student"))):
    with db_session() as conn:
        row = conn.execute(
            """
            SELECT s.*, u.first_name AS teacher_first_name, u.last_name AS teacher_last_name, u.email AS teacher_email
            FROM sessions s
            JOIN users u ON u.id = s.teacher_id
            WHERE s.id = ?
            """,
            (session_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Session not found.")
        session_item = dict(row)
        session_item["teacher_name"] = f"{session_item['teacher_first_name']} {session_item['teacher_last_name']}"
        session_item["viewer_count"] = hub.get_viewer_count(session_id)
        session_item["broadcaster_streaming"] = hub.is_broadcaster_streaming(session_id)

        materials = [
            dict(m)
            for m in conn.execute(
                "SELECT id, session_id, title, material_type, content, file_name, created_at FROM session_materials WHERE session_id = ? ORDER BY id DESC",
                (session_id,),
            ).fetchall()
        ]
        attendance_row = conn.execute(
            "SELECT joined_at, last_seen_at FROM attendance WHERE session_id = ? AND student_id = ?",
            (session_id, user["id"]),
        ).fetchone()

    return {
        "session": session_item,
        "materials": materials,
        "attendance": dict(attendance_row) if attendance_row else None,
    }


@router.get("/materials/{material_id}/download")
def download_material(material_id: int, user=Depends(get_current_user)):
    with db_session() as conn:
        mat = conn.execute(
            "SELECT id, material_type, file_name, file_path FROM session_materials WHERE id = ?",
            (material_id,),
        ).fetchone()
    if not mat or mat["material_type"] != "file" or not mat["file_path"]:
        raise HTTPException(status_code=404, detail="File material not found.")

    base = UPLOADS_DIR.resolve()
    target = (UPLOADS_DIR / mat["file_path"]).resolve()
    if not str(target).startswith(str(base)) or not target.is_file():
        raise HTTPException(status_code=404, detail="File not found on disk.")

    return FileResponse(path=str(target), filename=mat["file_name"] or target.name)
