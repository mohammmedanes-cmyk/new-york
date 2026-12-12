from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from director import routes as director_routes
from shared import auth_routes, ws_routes
from shared.database import init_db
from student import routes as student_routes
from teacher import routes as teacher_routes

BASE_DIR = Path(__file__).resolve().parent.parent
SHARED_DIR = BASE_DIR / "shared"
STUDENT_DIR = BASE_DIR / "student"
TEACHER_DIR = BASE_DIR / "teacher"
DIRECTOR_DIR = BASE_DIR / "director"


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(title="New York Campus", version="1.0.0", lifespan=lifespan)

# Role-separated static asset mounts
app.mount("/shared-assets", StaticFiles(directory=str(SHARED_DIR)), name="shared-assets")
app.mount("/student-assets", StaticFiles(directory=str(STUDENT_DIR)), name="student-assets")
app.mount("/teacher-assets", StaticFiles(directory=str(TEACHER_DIR)), name="teacher-assets")
app.mount("/director-assets", StaticFiles(directory=str(DIRECTOR_DIR)), name="director-assets")

# API & WebSocket routers
app.include_router(auth_routes.router)
app.include_router(student_routes.router)
app.include_router(teacher_routes.router)
app.include_router(director_routes.router)
app.include_router(ws_routes.router)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/")
def landing_page():
    return FileResponse(str(SHARED_DIR / "landing.html"))


@app.get("/student")
def student_app():
    return FileResponse(str(STUDENT_DIR / "student.html"))


@app.get("/teacher")
def teacher_app():
    return FileResponse(str(TEACHER_DIR / "teacher.html"))


@app.get("/director")
def director_app():
    return FileResponse(str(DIRECTOR_DIR / "director.html"))
