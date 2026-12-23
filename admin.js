"use strict";
{
  const 계정 = "sejin4562-svg", 저장소 = "sejin4562-svg.github.io", 최대 = 20 * 1024 * 1024;
  const $ = (id) => document.getElementById(id);
  const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);

  let 열쇠 = "", 연습 = false, 기준 = null; // 기준: 불러온 시점의 { branch, commit, tree, paths }
  let data = null, 머리말 = "", 처음 = "", 고칠 = -1, 새사진 = null;
  const 새파일 = new Map(); // 올릴 파일: 경로 -> Blob

  const say = (text, bad) => { $("say").textContent = text; $("say").className = bad ? "bad" : ""; $("say").hidden = !text; if (text) scrollTo(0, 0); };

  /* GitHub */
  const api = async (path, method = "GET", body) => {
    const r = await fetch(`https://api.github.com/repos/${계정}/${저장소}${path}`, {
      method, cache: "no-store", body: body && JSON.stringify(body),
      headers: { Authorization: "Bearer " + 열쇠, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    });
    if (!r.ok) throw Object.assign(new Error("GitHub " + r.status), { status: r.status });
    return r.json();
  };
  const why = (e) => e.status === 401 ? "열쇠가 맞지 않거나 기한이 지났습니다. 새로 만들어 주세요."
    : e.status === 403 || e.status === 404 ? "이 열쇠로는 자료실 저장소를 고칠 수 없습니다. 저장소 선택과 Contents 권한을 확인해 주세요."
    : e.status === 409 || e.status === 422 ? "그사이 사이트가 다른 곳에서 바뀌었습니다. 새로고침한 뒤 다시 고쳐 주세요."
    : e.status ? `GitHub에서 처리하지 못했습니다(${e.status}). 잠시 뒤에 다시 해 주세요.` : e.message === "Failed to fetch" ? "인터넷에 연결되지 않았습니다." : e.message;
  const base64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(",") + 1)); r.onerror = () => no(new Error("파일을 읽지 못했습니다.")); r.readAsDataURL(blob); });
  const readBlob = async (path) => {
    const f = 기준.paths.get(path);
    const b = await api("/git/blobs/" + f);
    return new TextDecoder().decode(Uint8Array.from(atob(b.content.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
  };
  const load = async () => {
    const repo = await api("");
    if (!repo.permissions || !repo.permissions.push) throw Object.assign(new Error(), { status: 403 });
    const branch = repo.default_branch, ref = await api("/git/ref/heads/" + branch);
    const commit = ref.object.sha, tree = (await api("/git/commits/" + commit)).tree.sha;
    const all = await api(`/git/trees/${tree}?recursive=1`);
    기준 = { branch, commit, tree, paths: new Map(all.tree.filter((f) => f.type === "blob").map((f) => [f.path, f.sha])) };
    open(await readBlob("materials.js"));
  };

  /* 자료 파일 읽고 쓰기 */
  const open = (text) => {
    const at = text.indexOf("const 꿈자반 = ");
    if (at < 0) throw new Error("materials.js를 읽지 못했습니다.");
    머리말 = text.slice(0, at) + "const 꿈자반 = ";
    data = JSON.parse(text.slice(머리말.length, text.lastIndexOf("}") + 1));
    처음 = JSON.stringify(data);
    $("career").value = data.이력.map((v) => v.join(" | ")).join("\n");
    $("login").hidden = true; $("work").hidden = false; $("save").hidden = false;
    $("state").textContent = 연습 ? "연습 중" : "";
    draw();
  };
  const write = () => 머리말 + JSON.stringify(data, null, 2) + ";\n";
  const changed = () => data && (JSON.stringify(data) !== 처음 || 새파일.size > 0);
  const inner = (주소) => /^(apps|files)\//.test(주소) ? decodeURI(주소.replace(/[?#].*$/, "")) : "";
  const used = (d) => new Set(d.자료목록.flatMap((m) => ["images/" + m.그림, ...m.링크.map((l) => inner(l.주소))]).filter(Boolean));

  const src = (그림) => 새파일.has("images/" + 그림) ? URL.createObjectURL(새파일.get("images/" + 그림)) : "images/" + encodeURIComponent(그림);
  const draw = () => {
    const btn = (글, 이름, f, off) => { const b = make("button", { type: "button", textContent: 글, onclick: f, disabled: !!off }); b.setAttribute("aria-label", 이름); return b; };
    $("list").replaceChildren(...data.자료목록.map((m, i, all) => {
      const move = (d) => () => { all.splice(i + d, 0, all.splice(i, 1)[0]); draw(); };
      const del = btn("삭제", m.제목 + " 삭제", () => { if (confirm(`‘${m.제목}’을 목록에서 뺄까요? ‘사이트에 반영’을 눌러야 실제로 빠집니다.`)) { all.splice(i, 1); draw(); } });
      del.className = "del";
      return make("div", { className: "item" }, make("img", { src: src(m.그림), alt: "" }),
        make("div", {}, make("b", { textContent: m.제목 }), make("span", { className: "hint", textContent: [m.자료실, m.학년, m.과목].filter(Boolean).join(", ") })),
        make("div", { className: "row" }, btn("위로", m.제목 + " 위로", move(-1), !i), btn("아래로", m.제목 + " 아래로", move(1), i === all.length - 1), btn("고치기", m.제목 + " 고치기", () => edit(i)), del));
    }));
    $("save").disabled = !changed();
  };

  /* 자료 하나 고치기 */
  // 카드에서 앞의 셋은 초록 단추, 체험하기는 아랫줄에 보임
  const 바로 = ["열기", "내려받기", "우리반 개설"], 단추 = [...바로, "설명", "체험하기"];
  const linkRow = (l = { 글: "", 주소: "" }) => {
    const 글 = make("select", {}, ...[...new Set([...단추, l.글].filter(Boolean))].map((v) => make("option", { value: v, textContent: v }))); 글.value = l.글 || 단추[0];
    const 주소 = make("input", { value: l.주소, placeholder: "https:// 주소, 또는 아래에서 파일 고르기" });
    const 파일 = make("input", { type: "file" });
    글.setAttribute("aria-label", "단추 종류"); 주소.setAttribute("aria-label", "단추 주소"); 파일.setAttribute("aria-label", "올릴 파일");
    const row = make("div", { className: "link" }, 글, 주소, 파일, make("div", { className: "row" }, make("button", { type: "button", className: "del", textContent: "이 단추 빼기", onclick: () => row.remove() })));
    row.style.cssText = "display:grid;gap:8px;padding-bottom:12px;border-bottom:2px solid #e9d6b6";
    row.read = () => ({ 글: 글.value.trim(), 주소: 주소.value.trim(), 파일: 파일.files[0] });
    return row;
  };
  const edit = (i) => {
    고칠 = i; 새사진 = null; say("");
    const m = i < 0 ? { 제목: "", 자료실: "수업", 학년: "5학년", 과목: "", 태그: [], 설명: "", 그림: "", 링크: [{ 글: "", 주소: "" }] } : data.자료목록[i];
    const f = $("edit"); f.reset();
    for (const k of ["제목", "자료실", "학년", "과목", "설명"]) f.elements[k].value = m[k];
    f.elements.태그.value = m.태그.join(", ");
    $("editTitle").textContent = i < 0 ? "새 자료" : "자료 고치기";
    $("links").replaceChildren($("links").firstElementChild, ...m.링크.map(linkRow));
    $("preview").hidden = !m.그림; if (m.그림) $("preview").src = src(m.그림);
    $("work").hidden = true; $("save").hidden = true; f.hidden = false; scrollTo(0, 0); f.elements.제목.focus();
  };
  const close = () => { $("edit").hidden = true; $("work").hidden = false; $("save").hidden = false; draw(); };

  // 사진을 800×560으로 줄이면서 촬영 위치 같은 숨은 정보도 지움
  const shrink = async (file) => {
    const b = await createImageBitmap(file).catch(() => { throw new Error("이 사진은 열 수 없습니다. PNG나 JPG로 골라 주세요."); });
    const c = make("canvas", { width: 800, height: 560 }), g = c.getContext("2d"), k = Math.max(800 / b.width, 560 / b.height);
    g.imageSmoothingQuality = "high"; g.fillStyle = "#fff"; g.fillRect(0, 0, 800, 560);
    g.drawImage(b, (800 - b.width * k) / 2, 0, b.width * k, b.height * k);
    return new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.86));
  };
  const freeName = (dir, name) => {
    const dot = name.lastIndexOf("."), ext = dot > 0 ? name.slice(dot).toLowerCase() : "";
    const stem = (dot > 0 ? name.slice(0, dot) : name).normalize("NFC").replace(/[^0-9A-Za-z가-힣_-]+/g, "-").replace(/^-+|-+$/g, "") || "file";
    const taken = (p) => 새파일.has(p) || (기준 && 기준.paths.has(p));
    let p = dir + stem + ext; for (let n = 2; taken(p); n++) p = `${dir}${stem}-${n}${ext}`;
    return p;
  };

  $("pic").onchange = async () => {
    const f = $("pic").files[0]; if (!f) return;
    try { 새사진 = await shrink(f); $("preview").src = URL.createObjectURL(새사진); $("preview").hidden = false; say(""); }
    catch (e) { 새사진 = null; $("pic").value = ""; say(e.message, true); }
  };
  $("addLink").onclick = () => $("links").append(linkRow());
  $("add").onclick = () => edit(-1);
  $("cancel").onclick = () => { say(""); close(); };
  $("edit").onsubmit = (ev) => {
    ev.preventDefault();
    try {
      const f = $("edit").elements, 옛 = 고칠 < 0 ? {} : data.자료목록[고칠];
      const rows = [...$("links").querySelectorAll(".link")].map((r) => r.read()).filter((l) => l.주소 || l.파일);
      if (!rows.length) throw new Error("단추를 하나 이상 넣어 주세요.");
      if (rows.filter((l) => 바로.includes(l.글)).length !== 1) throw new Error("열기, 내려받기, 우리반 개설 중 하나를 꼭 넣어 주세요. 둘 이상은 넣을 수 없습니다.");
      if (!옛.그림 && !새사진) throw new Error("화면 사진을 골라 주세요.");
      for (const l of rows) {
        if (rows.filter((r) => r.글 === l.글).length > 1) throw new Error(`‘${l.글}’ 단추가 두 개입니다. 하나만 남겨 주세요.`);
        if (l.파일 && l.파일.size > 최대) throw new Error(`‘${l.파일.name}’은 20MB가 넘습니다. 큰 파일은 구글 드라이브에 두고 주소를 넣어 주세요.`);
        if (l.파일 && /\.(exe|msi|bat|cmd|ps1)$/i.test(l.파일.name)) throw new Error("실행 파일은 GitHub Releases에 올리고 주소를 넣어 주세요.");
        if (!l.파일 && !/^(https:\/\/[^\s]+|(apps|files)\/[^\s]+|#[a-z]+)$/.test(l.주소)) throw new Error(`‘${l.글}’ 단추의 주소는 https:// 로 시작해야 합니다.`);
      }
      const 링크 = rows.map((l) => {
        if (!l.파일) return { 글: l.글, 주소: l.주소 };
        const p = freeName(/\.html?$/i.test(l.파일.name) ? "apps/" : "files/", l.파일.name);
        새파일.set(p, l.파일); return { 글: l.글, 주소: encodeURI(p) };
      });
      let 그림 = 옛.그림;
      if (새사진) { const p = freeName("images/", "app-" + Date.now().toString(36) + ".jpg"); 새파일.set(p, 새사진); 그림 = p.slice(7); }
      const d = new Date(), 오늘 = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
      const m = { 제목: f.제목.value.trim(), 자료실: f.자료실.value, 학년: f.학년.value, 과목: f.과목.value, 태그: f.태그.value.split(",").map((v) => v.trim().replace(/^#/, "")).filter(Boolean), 설명: f.설명.value.trim(), 그림, 링크, 올린날: 옛.올린날 || 오늘 };
      if (고칠 < 0) data.자료목록.unshift(m); else data.자료목록[고칠] = m;
      say("목록에 넣었습니다. ‘사이트에 반영’을 누르면 올라갑니다."); close();
    } catch (e) { say(e.message, true); }
  };
  $("career").oninput = () => {
    data.이력 = $("career").value.split("\n").map((v) => v.trim()).filter(Boolean).map((v) => { const at = v.indexOf("|"); return at < 0 ? ["", v] : [v.slice(0, at).trim(), v.slice(at + 1).trim()]; });
    $("save").disabled = !changed();
  };

  /* 한 번의 기록으로 묶어 올리기 */
  $("save").onclick = async () => {
    const 쓰는 = used(data);
    for (const p of [...새파일.keys()]) if (!쓰는.has(p)) 새파일.delete(p);
    if (연습) return say("연습 중이라 저장하지 않았습니다. 사이트를 공개한 뒤에는 이 단추로 올라갑니다.");
    $("save").disabled = true; $("add").disabled = true; $("state").textContent = "올리는 중";
    let 됨 = false;
    try {
      // 목록에서 빠진 파일은 함께 지움. 첫 화면에서도 쓰는 그림은 남김
      const 첫화면 = await readBlob("index.html"), 지울 = [];
      for (const p of used(JSON.parse(처음))) {
        if (쓰는.has(p) || 첫화면.includes(p)) continue;
        // 여러 학급이 이 주소로 들어오므로 목록에서 빼도 파일은 남김
        if (p.startsWith("apps/growth-room/")) continue;
        const dir = p.endsWith("/index.html") ? p.slice(0, -10) : "";
        for (const q of 기준.paths.keys()) if (q === p || (dir && q.startsWith(dir))) 지울.push(q);
      }
      if (지울.length && !confirm(`더는 쓰지 않는 파일 ${지울.length}개를 사이트에서 함께 지웁니다.\n${지울.slice(0, 6).join("\n")}${지울.length > 6 ? "\n…" : ""}\n\nGitHub의 수정 기록에는 남습니다.`)) return;
      const tree = 지울.map((path) => ({ path, mode: "100644", type: "blob", sha: null }));
      for (const [path, blob] of 새파일) tree.push({ path, mode: "100644", type: "blob", sha: (await api("/git/blobs", "POST", { content: await base64(blob), encoding: "base64" })).sha });
      tree.push({ path: "materials.js", mode: "100644", type: "blob", content: write() });
      const t = await api("/git/trees", "POST", { base_tree: 기준.tree, tree });
      const c = await api("/git/commits", "POST", { message: "관리 페이지에서 자료실 수정", tree: t.sha, parents: [기준.commit] });
      await api("/git/refs/heads/" + 기준.branch, "PATCH", { sha: c.sha, force: false });
      됨 = true; 처음 = JSON.stringify(data); 새파일.clear();
      await load();
      say("올렸습니다. 사이트에는 1~2분 뒤에 보입니다.");
    } catch (e) { say(됨 ? "올렸습니다. 더 고치려면 새로고침해 주세요." : why(e), !됨); }
    finally { $("state").textContent = ""; $("add").disabled = false; $("save").disabled = !changed(); }
  };

  $("owner").value = 계정; $("repoName").textContent = 저장소;
  $("login").onsubmit = async (ev) => {
    ev.preventDefault(); 열쇠 = $("token").value.trim();
    try { await load(); $("token").value = ""; say(""); } catch (e) { 열쇠 = ""; say(why(e), true); }
  };
  $("practice").hidden = !local;
  $("practice").onclick = async () => {
    연습 = true;
    try { open(await (await fetch("materials.js", { cache: "no-store" })).text()); say("연습으로 열었습니다. 마음껏 눌러 보셔도 저장되지 않습니다."); } catch (e) { say(why(e), true); }
  };
  addEventListener("beforeunload", (e) => { if (changed()) e.preventDefault(); });
}
