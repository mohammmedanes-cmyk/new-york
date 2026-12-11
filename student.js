(() => {
  const { api, toast, esc, formatTime, wsUrl, loadCatalog, populateSelect, getToken, setToken, clearToken, RTC_CONFIG } = window.EduApp;

  const ROLE = "student";
  let currentUser = null;
  let currentFilter = "mine";
  let activeSession = null;
  let ws = null;
  let pc = null;
  let pendingIce = [];
  let handRaised = false;
  let heartbeatTimer = null;

  const authView = document.getElementById("student-auth-view");
  const appView = document.getElementById("student-app-view");
  const dashPanel = document.getElementById("student-dashboard-panel");
  const roomPanel = document.getElementById("student-room-panel");
  const navPill = document.getElementById("student-nav-pill");
  const logoutBtn = document.getElementById("student-logout-btn");

  const loginForm = document.getElementById("student-login-form");
  const registerForm = document.getElementById("student-register-form");
  const tabLogin = document.getElementById("tab-student-login");
  const tabRegister = document.getElementById("tab-student-register");

  const remoteVideo = document.getElementById("st-remote-video");
  const videoOverlay = document.getElementById("st-video-overlay");
  const statusTitle = document.getElementById("st-video-status-title");
  const statusSub = document.getElementById("st-video-status-sub");
  const unmuteBtn = document.getElementById("st-unmute-btn");

  function switchAuthTab(mode) {
    if (mode === "login") {
      tabLogin.classList.add("active");
      tabRegister.classList.remove("active");
      loginForm.classList.remove("hidden");
      registerForm.classList.add("hidden");
    } else {
      tabRegister.classList.add("active");
      tabLogin.classList.remove("active");
      registerForm.classList.remove("hidden");
      loginForm.classList.add("hidden");
    }
  }

  tabLogin.addEventListener("click", () => switchAuthTab("login"));
  tabRegister.addEventListener("click", () => switchAuthTab("register"));

  async function initCatalog() {
    try {
      const data = await loadCatalog();
      populateSelect(document.getElementById("st-reg-classroom"), data.classrooms, "name", "name", "Select Classroom...");
      populateSelect(document.getElementById("st-reg-speciality"), data.specialities, "name", "name", "Select Speciality...");
    } catch (err) {
      toast(err.message, "error");
    }
  }

  function showApp(user) {
    currentUser = user;
    authView.classList.add("hidden");
    appView.classList.remove("hidden");
    navPill.textContent = `${user.first_name} ${user.last_name} • ${user.classroom}`;
    navPill.classList.remove("hidden");
    logoutBtn.classList.remove("hidden");

    document.getElementById("st-welcome-name").textContent = `Welcome, ${user.first_name} ${user.last_name}`;
    document.getElementById("st-profile-meta").textContent =
      `Classroom: ${user.classroom} • Speciality: ${user.speciality} • Born: ${user.date_of_birth} (${user.place_of_birth})`;

    loadSessions();
  }

  function showAuth() {
    leaveRoomCleanup();
    currentUser = null;
    appView.classList.add("hidden");
    authView.classList.remove("hidden");
    navPill.classList.add("hidden");
    logoutBtn.classList.add("hidden");
  }

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const res = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: document.getElementById("st-login-email").value,
          password: document.getElementById("st-login-password").value,
          expected_role: ROLE,
        }),
      });
      setToken(ROLE, res.token);
      toast("Signed in successfully!", "success");
      showApp(res.user);
    } catch (err) {
      toast(err.message, "error");
    }
  });

  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const payload = {
        last_name: document.getElementById("st-reg-last").value,
        first_name: document.getElementById("st-reg-first").value,
        classroom: document.getElementById("st-reg-classroom").value,
        speciality: document.getElementById("st-reg-speciality").value,
        date_of_birth: document.getElementById("st-reg-dob").value,
        place_of_birth: document.getElementById("st-reg-pob").value,
        email: document.getElementById("st-reg-email").value,
        password: document.getElementById("st-reg-password").value,
      };
      const res = await api("/api/auth/register/student", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setToken(ROLE, res.token);
      toast("Student account created!", "success");
      showApp(res.user);
    } catch (err) {
      toast(err.message, "error");
    }
  });

  logoutBtn.addEventListener("click", () => {
    clearToken(ROLE);
    showAuth();
  });

  document.getElementById("st-filter-mine").addEventListener("click", () => {
    currentFilter = "mine";
    document.getElementById("st-filter-mine").className = "btn btn-primary btn-sm";
    document.getElementById("st-filter-all").className = "btn btn-secondary btn-sm";
    loadSessions();
  });

  document.getElementById("st-filter-all").addEventListener("click", () => {
    currentFilter = "all";
    document.getElementById("st-filter-all").className = "btn btn-primary btn-sm";
    document.getElementById("st-filter-mine").className = "btn btn-secondary btn-sm";
    loadSessions();
  });

  document.getElementById("st-refresh-sessions").addEventListener("click", loadSessions);

  async function loadSessions() {
    const grid = document.getElementById("student-sessions-grid");
    grid.innerHTML = `<div class="card muted">Loading sessions...</div>`;
    try {
      const res = await api(`/api/student/sessions?scope=${currentFilter}`, {}, ROLE);
      const sessions = res.sessions || [];
      if (!sessions.length) {
        grid.innerHTML = `<div class="card muted">No sessions available for this filter yet. Try switching to "All Sessions" or check back when your teacher opens a live class.</div>`;
        return;
      }
      grid.innerHTML = sessions
        .map((s) => {
          const badge =
            s.status === "live"
              ? `<span class="pill pill-live">LIVE NOW</span>`
              : s.status === "scheduled"
              ? `<span class="pill pill-warning">SCHEDULED</span>`
              : `<span class="pill">ENDED</span>`;
          const matchBadge = s.is_my_class ? `<span class="pill pill-accent">Your Class</span>` : "";
          const actionLabel = s.status === "live" ? "Join Live Camera Stream →" : "Open Session & Materials";
          return `
            <article class="card" style="display:flex; flex-direction:column; justify-content:space-between; gap:0.85rem;">
              <div>
                <div class="row-between" style="margin-bottom:0.5rem;">
                  <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">${badge}${matchBadge}</div>
                  <span class="pill">${s.viewer_count} watching</span>
                </div>
                <h3 style="margin:0 0 0.35rem;">${esc(s.title)}</h3>
                <div class="muted" style="font-size:0.86rem; margin-bottom:0.4rem;">
                  Teacher: <strong>${esc(s.teacher_name)}</strong> • ${esc(s.classroom)} • ${esc(s.speciality)}
                </div>
                <p class="muted" style="margin:0; font-size:0.88rem;">${esc(s.description || "Online study session")}</p>
              </div>
              <div class="row-between">
                <span class="muted" style="font-size:0.78rem;">${s.scheduled_for ? "Scheduled: " + esc(s.scheduled_for.replace("T", " ")) : formatTime(s.created_at)}</span>
                <button class="btn ${s.status === "live" ? "btn-primary" : "btn-secondary"} btn-sm join-sess-btn" data-id="${s.id}">
                  ${actionLabel}
                </button>
              </div>
            </article>
          `;
        })
        .join("");

      grid.querySelectorAll(".join-sess-btn").forEach((btn) => {
        btn.addEventListener("click", () => openClassroom(Number(btn.dataset.id)));
      });
    } catch (err) {
      grid.innerHTML = `<div class="alert alert-danger">${esc(err.message)}</div>`;
    }
  }

  async function openClassroom(sessionId) {
    try {
      const detail = await api(`/api/student/sessions/${sessionId}`, {}, ROLE);
      activeSession = detail.session;
      dashPanel.classList.add("hidden");
      roomPanel.classList.remove("hidden");

      document.getElementById("st-room-title").textContent = activeSession.title;
      document.getElementById("st-room-meta").textContent =
        `Teacher: ${activeSession.teacher_name} • ${activeSession.classroom} • ${activeSession.speciality}`;
      document.getElementById("st-room-live-badge").classList.toggle("hidden", activeSession.status !== "live");

      renderMaterials(detail.materials || []);
      connectSessionWs(sessionId);
    } catch (err) {
      toast(err.message, "error");
    }
  }

  function renderMaterials(materials) {
    const list = document.getElementById("st-materials-list");
    if (!materials.length) {
      list.innerHTML = `<div class="muted" style="font-size:0.88rem;">No study materials posted for this session yet.</div>`;
      return;
    }
    list.innerHTML = materials
      .map((m) => {
        if (m.material_type === "file") {
          const token = encodeURIComponent(getToken(ROLE));
          const url = `/api/student/materials/${m.id}/download?token=${token}`;
          return `
            <div class="item-row">
              <div>
                <strong>${esc(m.title)}</strong>
                <div class="muted" style="font-size:0.8rem;">File: ${esc(m.file_name)}</div>
              </div>
              <a class="btn btn-secondary btn-sm" href="${url}" target="_blank" rel="noopener">Download</a>
            </div>
          `;
        }
        if (m.material_type === "link") {
          return `
            <div class="item-row">
              <div>
                <strong>${esc(m.title)}</strong>
                <div class="muted" style="font-size:0.8rem;">${esc(m.content)}</div>
              </div>
              <a class="btn btn-secondary btn-sm" href="${esc(m.content)}" target="_blank" rel="noopener">Open Link</a>
            </div>
          `;
        }
        return `
          <div class="item-row" style="flex-direction:column; align-items:flex-start;">
            <strong>${esc(m.title)}</strong>
            <div style="white-space:pre-wrap; font-size:0.88rem; color:var(--text-secondary);">${esc(m.content)}</div>
          </div>
        `;
      })
      .join("");
  }

  function setVideoWaiting(title, sub) {
    statusTitle.textContent = title;
    statusSub.textContent = sub;
    videoOverlay.classList.remove("hidden");
  }

  function closePeer() {
    if (pc) {
      pc.close();
      pc = null;
    }
    pendingIce = [];
    remoteVideo.srcObject = null;
    unmuteBtn.classList.add("hidden");
  }

  function leaveRoomCleanup() {
    closePeer();
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (ws) {
      ws.close();
      ws = null;
    }
    handRaised = false;
    document.getElementById("st-raise-hand-btn").textContent = "✋ Raise Hand";
    activeSession = null;
  }

  document.getElementById("st-leave-room-btn").addEventListener("click", () => {
    leaveRoomCleanup();
    roomPanel.classList.add("hidden");
    dashPanel.classList.remove("hidden");
    loadSessions();
  });

  function appendChat(msg) {
    const box = document.getElementById("st-chat-messages");
    const div = document.createElement("div");
    div.className = "chat-msg";
    const roleTag = msg.sender_role === "teacher" ? `<span class="pill pill-accent" style="padding:0 0.4rem; font-size:0.68rem;">Teacher</span>` : "";
    div.innerHTML = `
      <div class="chat-msg-head">
        <span><strong>${esc(msg.sender_name)}</strong> ${roleTag}</span>
        <span>${formatTime(msg.created_at)}</span>
      </div>
      <div>${esc(msg.message)}</div>
    `;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  function connectSessionWs(sessionId) {
    leaveRoomCleanup();
    activeSession = { id: sessionId };
    document.getElementById("st-chat-messages").innerHTML = "";
    setVideoWaiting("Connecting to classroom...", "Joining live room...");

    ws = new WebSocket(wsUrl(sessionId, ROLE));

    ws.onopen = () => {
      heartbeatTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "heartbeat" }));
        }
      }, 25000);
    };

    ws.onmessage = async (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "room_state") {
        document.getElementById("st-room-viewers-pill").textContent = `${msg.viewer_count} watching`;
        (msg.chat_history || []).forEach(appendChat);
        if (msg.broadcaster_streaming) {
          setVideoWaiting("Teacher stream detected", "Negotiating live video feed...");
          ws.send(JSON.stringify({ type: "request_offer" }));
        } else {
          setVideoWaiting("Waiting for teacher's camera", "The live stream will appear automatically once the teacher starts their camera.");
        }
      } else if (msg.type === "viewer_joined" || msg.type === "viewer_left") {
        document.getElementById("st-room-viewers-pill").textContent = `${msg.viewer_count} watching`;
      } else if (msg.type === "broadcaster_status") {
        document.getElementById("st-room-live-badge").classList.toggle("hidden", !msg.streaming);
        if (!msg.streaming) {
          closePeer();
          setVideoWaiting("Teacher paused or stopped camera", "Waiting for teacher to resume live video.");
        } else {
          setVideoWaiting("Teacher started camera", "Connecting live video stream...");
          if (!pc) {
            ws.send(JSON.stringify({ type: "request_offer" }));
          }
        }
      } else if (msg.type === "rtc_offer") {
        await handleOffer(msg.sdp);
      } else if (msg.type === "rtc_ice") {
        if (msg.candidate) {
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
            } catch (e) {}
          } else {
            pendingIce.push(msg.candidate);
          }
        }
      } else if (msg.type === "chat") {
        appendChat(msg.message);
      } else if (msg.type === "session_ended") {
        closePeer();
        document.getElementById("st-room-live-badge").classList.add("hidden");
        setVideoWaiting("Session Ended", msg.reason || "The teacher ended this live class.");
        toast(msg.reason || "Session ended.", "info");
      }
    };

    ws.onclose = () => {
      if (activeSession) {
        setVideoWaiting("Disconnected from room", "Click Reconnect Stream or go back to sessions.");
      }
    };
  }

  async function handleOffer(sdp) {
    closePeer();
    pc = new RTCPeerConnection(RTC_CONFIG);

    pc.onicecandidate = (e) => {
      if (e.candidate && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "rtc_ice", candidate: e.candidate }));
      }
    };

    pc.ontrack = (e) => {
      if (e.streams && e.streams[0]) {
        remoteVideo.srcObject = e.streams[0];
        videoOverlay.classList.add("hidden");
        remoteVideo.play().catch(() => {
          remoteVideo.muted = true;
          remoteVideo.play().catch(() => {});
          unmuteBtn.classList.remove("hidden");
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc && (pc.connectionState === "failed" || pc.connectionState === "disconnected")) {
        setVideoWaiting("Stream connection interrupted", "Click Reconnect Stream to re-establish video.");
      }
    };

    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    for (const c of pendingIce) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(c));
      } catch (e) {}
    }
    pendingIce = [];

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "rtc_answer", sdp: pc.localDescription }));
    }
  }

  unmuteBtn.addEventListener("click", () => {
    remoteVideo.muted = false;
    remoteVideo.play().catch(() => {});
    unmuteBtn.classList.add("hidden");
  });

  document.getElementById("st-reconnect-stream-btn").addEventListener("click", () => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      setVideoWaiting("Reconnecting stream...", "Requesting fresh video stream from teacher...");
      ws.send(JSON.stringify({ type: "request_offer" }));
    } else if (activeSession) {
      connectSessionWs(activeSession.id);
    }
  });

  document.getElementById("st-raise-hand-btn").addEventListener("click", () => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    handRaised = !handRaised;
    ws.send(JSON.stringify({ type: "raise_hand", raised: handRaised }));
    document.getElementById("st-raise-hand-btn").textContent = handRaised ? "✋ Hand Raised (Lower)" : "✋ Raise Hand";
  });

  document.getElementById("st-chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = document.getElementById("st-chat-input");
    const text = input.value.trim();
    if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: "chat", message: text }));
    input.value = "";
  });

  async function bootstrap() {
    await initCatalog();
    const token = getToken(ROLE);
    if (!token) {
      showAuth();
      return;
    }
    try {
      const res = await api("/api/auth/me", {}, ROLE);
      if (res.user.role !== ROLE) throw new Error("Wrong role");
      showApp(res.user);
    } catch {
      clearToken(ROLE);
      showAuth();
    }
  }

  bootstrap();
})();
