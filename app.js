const STORAGE_KEY = "chronoflow.tasks.v1";
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

const state = {
  tasks: [],
  selectedDate: toDateInputValue(new Date()),
  calendarMonth: startOfMonth(new Date()),
  currentView: "day",
  reminderLog: {},
  editingId: null,
  transientAlertTimer: null,
  titleFlashTimer: null,
  originalTitle: document.title,
  audioContextReady: false,
};

const elements = {
  statsGrid: document.getElementById("statsGrid"),
  notifyButton: document.getElementById("notifyButton"),
  chatLog: document.getElementById("chatLog"),
  nlForm: document.getElementById("nlForm"),
  nlInput: document.getElementById("nlInput"),
  heroDateTitle: document.getElementById("heroDateTitle"),
  heroSummary: document.getElementById("heroSummary"),
  todayButton: document.getElementById("todayButton"),
  toggleViewButton: document.getElementById("toggleViewButton"),
  notifyStatus: document.getElementById("notifyStatus"),
  globalAlert: document.getElementById("globalAlert"),
  prevDateButton: document.getElementById("prevDateButton"),
  nextDateButton: document.getElementById("nextDateButton"),
  selectedDateInput: document.getElementById("selectedDateInput"),
  dayView: document.getElementById("dayView"),
  calendarView: document.getElementById("calendarView"),
  taskForm: document.getElementById("taskForm"),
  taskId: document.getElementById("taskId"),
  taskTitle: document.getElementById("taskTitle"),
  taskDate: document.getElementById("taskDate"),
  taskReminder: document.getElementById("taskReminder"),
  taskStart: document.getElementById("taskStart"),
  taskEnd: document.getElementById("taskEnd"),
  taskNotes: document.getElementById("taskNotes"),
  subtasksList: document.getElementById("subtasksList"),
  addSubtaskButton: document.getElementById("addSubtaskButton"),
  resetFormButton: document.getElementById("resetFormButton"),
  editorModeLabel: document.getElementById("editorModeLabel"),
  conflictDialog: document.getElementById("conflictDialog"),
  conflictList: document.getElementById("conflictList"),
};

function initialize() {
  loadTasks();
  seedExamples();
  bindEvents();
  resetForm();
  updateNotificationButton();
  addChatMessage(
    "assistant",
    "可以直接说“今天 14:00-15:00 写周报 提前10分钟提醒”，也可以输入“查看明天日程”。"
  );
  render();
  startReminderLoop();
}

function bindEvents() {
  elements.notifyButton.addEventListener("click", requestNotificationPermission);
  elements.todayButton.addEventListener("click", () => {
    state.selectedDate = toDateInputValue(new Date());
    state.calendarMonth = startOfMonth(new Date());
    render();
  });
  elements.toggleViewButton.addEventListener("click", toggleView);
  elements.prevDateButton.addEventListener("click", () => shiftSelectedDate(-1));
  elements.nextDateButton.addEventListener("click", () => shiftSelectedDate(1));
  elements.selectedDateInput.addEventListener("change", (event) => {
    state.selectedDate = event.target.value;
    state.calendarMonth = startOfMonth(fromDateInputValue(state.selectedDate));
    render();
  });
  elements.taskForm.addEventListener("submit", handleTaskSubmit);
  elements.addSubtaskButton.addEventListener("click", () => addSubtaskEditor());
  elements.resetFormButton.addEventListener("click", resetForm);
  elements.nlForm.addEventListener("submit", handleNaturalLanguage);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) checkReminders();
  });
  document.addEventListener("pointerdown", prepareAudioContext, { once: true });
}

function loadTasks() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    state.tasks = [];
    return;
  }

  try {
    state.tasks = JSON.parse(raw);
  } catch (error) {
    console.error("Failed to parse tasks", error);
    state.tasks = [];
  }
}

function saveTasks() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.tasks));
}

function seedExamples() {
  if (state.tasks.length > 0) return;

  const today = toDateInputValue(new Date());
  state.tasks = [
    {
      id: crypto.randomUUID(),
      title: "团队站会",
      date: today,
      startTime: "09:30",
      endTime: "10:00",
      notes: "同步昨日进展与今天重点",
      reminderMinutes: 10,
      completed: false,
      subtasks: [
        { id: crypto.randomUUID(), title: "更新 blocker", startTime: "09:30", endTime: "09:40", completed: false },
        { id: crypto.randomUUID(), title: "确认交付节点", startTime: "09:40", endTime: "10:00", completed: false },
      ],
    },
    {
      id: crypto.randomUUID(),
      title: "方案评审",
      date: today,
      startTime: "09:45",
      endTime: "10:30",
      notes: "演示新的页面交互原型",
      reminderMinutes: 15,
      completed: false,
      subtasks: [],
    },
  ];
  saveTasks();
}

function render() {
  const tasksForDay = getTasksForDate(state.selectedDate);
  const dayConflicts = collectDayConflicts(state.selectedDate);
  elements.selectedDateInput.value = state.selectedDate;
  elements.heroDateTitle.textContent = buildHeroTitle(state.selectedDate);
  elements.heroSummary.textContent = buildHeroSummary(tasksForDay, dayConflicts);
  elements.toggleViewButton.textContent = state.currentView === "day" ? "切换到月历" : "切换到日视图";
  elements.todayButton.classList.toggle("hidden", isViewingToday());
  renderStats(tasksForDay, dayConflicts);
  renderDayView(tasksForDay, dayConflicts);
  renderCalendarView();
  renderGlobalAlert(dayConflicts);
}

function renderStats(tasksForDay, dayConflicts) {
  const completedCount = tasksForDay.filter((task) => task.completed).length;
  const totalMinutes = tasksForDay.reduce((sum, task) => sum + diffMinutes(task.startTime, task.endTime), 0);
  const subtaskCount = tasksForDay.reduce((sum, task) => sum + task.subtasks.length, 0);
  const stats = [
    { label: "今日事项", value: String(tasksForDay.length) },
    { label: "冲突提醒", value: String(dayConflicts.length) },
    { label: "已完成", value: String(completedCount) },
    { label: "总时长", value: `${totalMinutes}m` },
    { label: "子事项", value: String(subtaskCount) },
  ];

  elements.statsGrid.innerHTML = stats
    .map(
      (item) => `
        <article class="stat-card">
          <p class="stat-label">${item.label}</p>
          <div class="stat-value">${item.value}</div>
        </article>
      `
    )
    .join("");
}

function renderDayView(tasksForDay, dayConflicts) {
  const dayMap = new Map(dayConflicts.map((item) => [item.taskId, item]));
  elements.dayView.classList.toggle("hidden", state.currentView !== "day");
  elements.calendarView.classList.toggle("hidden", state.currentView !== "calendar");

  if (state.currentView !== "day") return;

  if (tasksForDay.length === 0) {
    elements.dayView.innerHTML = `<div class="empty-state">当前日期暂无事项，可在右侧录入新日程或用自然语言快速创建。</div>`;
    return;
  }

  elements.dayView.innerHTML = `
    <div class="day-list">
      ${tasksForDay
        .map((task) => {
          const conflict = dayMap.get(task.id);
          const duration = diffMinutes(task.startTime, task.endTime);
          return `
            <article class="task-card ${conflict ? "conflict" : ""} ${task.completed ? "completed" : ""}">
              <div class="time-badge">
                <strong>${task.startTime}</strong>
                <span>${task.endTime}</span>
                ${task.completed ? '<span class="meta-chip success-chip time-status">已手动确认完成</span>' : ""}
              </div>
              <div>
                <h3>${escapeHtml(task.title)}</h3>
                <div class="task-meta">
                  <span class="meta-chip">${duration} 分钟</span>
                  <span class="meta-chip">提醒 ${task.reminderMinutes} 分钟前</span>
                  ${conflict ? `<span class="meta-chip danger-chip">冲突：${escapeHtml(conflict.withTitle)}</span>` : ""}
                </div>
                ${task.notes ? `<p class="task-notes">${escapeHtml(task.notes)}</p>` : ""}
                ${
                  task.subtasks.length > 0
                    ? `<div class="subtask-inline-list">
                        ${task.subtasks
                          .map(
                            (subtask) => `
                              <div class="subtask-inline-item">
                                <strong>${escapeHtml(subtask.title)}</strong>
                                <span>${subtask.startTime}</span>
                                <span>${subtask.endTime}</span>
                                <span class="meta-chip ${subtask.completed ? "success-chip" : ""}">
                                  ${subtask.completed ? "已完成" : "待完成"}
                                </span>
                              </div>
                            `
                          )
                          .join("")}
                      </div>`
                    : ""
                }
              </div>
              <div class="task-actions">
                <button class="ghost-button" type="button" onclick="editTask('${task.id}')">编辑</button>
                <button class="ghost-button" type="button" onclick="toggleTaskComplete('${task.id}')">
                  ${task.completed ? "取消完成" : "确认完成"}
                </button>
                ${
                  task.subtasks.length > 0
                    ? `<button class="ghost-button" type="button" onclick="toggleAllSubtasks('${task.id}')">子事项全部完成</button>`
                    : ""
                }
                <button class="ghost-button" type="button" onclick="deleteTask('${task.id}')">删除</button>
              </div>
            </article>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderCalendarView() {
  if (state.currentView !== "calendar") return;

  const monthStart = state.calendarMonth;
  const cursor = new Date(monthStart);
  cursor.setDate(1 - monthStart.getDay());
  const cells = [];

  for (let index = 0; index < 42; index += 1) {
    const dateValue = toDateInputValue(cursor);
    const dayTasks = getTasksForDate(dateValue);
    const conflicts = collectDayConflicts(dateValue);
    cells.push(`
      <button class="calendar-day ${isSameDay(cursor, monthStart) ? "" : ""} ${
        isSameDateValue(dateValue, state.selectedDate) ? "active" : ""
      } ${cursor.getMonth() !== monthStart.getMonth() ? "muted" : ""}" type="button" onclick="selectCalendarDate('${dateValue}')">
        <strong>${cursor.getDate()}</strong>
        <div>${dayTasks.length} 个事项</div>
        ${dayTasks
          .slice(0, 4)
          .map((task) => {
            const hasConflict = conflicts.some((item) => item.taskId === task.id);
            return `
              <div class="calendar-task-item ${task.completed ? "completed" : ""}" title="${escapeHtml(task.title)}">
                <span class="calendar-task-dot ${hasConflict ? "conflict" : ""}"></span>
                <span class="calendar-task-title">${escapeHtml(task.title)}</span>
              </div>
            `;
          })
          .join("")}
      </button>
    `);
    cursor.setDate(cursor.getDate() + 1);
  }

  elements.calendarView.innerHTML = `
    <div class="panel-head">
      <h3>${monthStart.getFullYear()} 年 ${monthStart.getMonth() + 1} 月</h3>
      <div class="date-nav">
        <button class="icon-button" type="button" onclick="shiftCalendarMonth(-1)">‹</button>
        <button class="icon-button" type="button" onclick="shiftCalendarMonth(1)">›</button>
      </div>
    </div>
    <div class="calendar-grid">
      ${WEEKDAYS.map((day) => `<div class="calendar-weekday">${day}</div>`).join("")}
      ${cells.join("")}
    </div>
  `;
}

function renderGlobalAlert(dayConflicts) {
  if (dayConflicts.length === 0) {
    elements.globalAlert.classList.add("hidden");
    elements.globalAlert.innerHTML = "";
    return;
  }

  const uniqueCount = new Set(dayConflicts.map((item) => item.taskId)).size;
  elements.globalAlert.classList.remove("hidden");
  elements.globalAlert.innerHTML = `
    <strong>强提醒：</strong> ${state.selectedDate} 存在 ${dayConflicts.length} 组时间冲突，涉及 ${uniqueCount} 个事项。请优先调整重叠时段。
  `;
}

function handleTaskSubmit(event) {
  event.preventDefault();
  try {
    const draft = collectFormData();
    const conflicts = detectConflictsForTask(draft);

    const commitTask = () => {
      upsertTask(draft);
      state.selectedDate = draft.date;
      state.calendarMonth = startOfMonth(fromDateInputValue(draft.date));
      resetForm();
      render();
    };

    if (conflicts.length === 0) {
      commitTask();
      return;
    }

    showConflictDialog(conflicts).then((confirmed) => {
      if (confirmed) commitTask();
    });
  } catch (error) {
    window.alert(error.message || "保存失败，请检查输入内容。");
  }
}

function collectFormData() {
  const subtasks = Array.from(elements.subtasksList.querySelectorAll(".subtask-editor")).map((row) => ({
    id: row.dataset.id || crypto.randomUUID(),
    title: row.querySelector('[data-field="title"]').value.trim(),
    startTime: row.querySelector('[data-field="start"]').value,
    endTime: row.querySelector('[data-field="end"]').value,
    completed: row.dataset.completed === "true",
  }));

  validateSubtasks(subtasks);

  return {
    id: elements.taskId.value || crypto.randomUUID(),
    title: elements.taskTitle.value.trim(),
    date: elements.taskDate.value,
    startTime: elements.taskStart.value,
    endTime: elements.taskEnd.value,
    notes: elements.taskNotes.value.trim(),
    reminderMinutes: Number(elements.taskReminder.value),
    completed: false,
    subtasks,
  };
}

function validateSubtasks(subtasks) {
  const parentStart = elements.taskStart.value;
  const parentEnd = elements.taskEnd.value;

  subtasks.forEach((subtask, index) => {
    if (!subtask.title || !subtask.startTime || !subtask.endTime) {
      throw new Error(`第 ${index + 1} 个子事项信息不完整`);
    }
    if (subtask.endTime <= subtask.startTime) {
      throw new Error(`第 ${index + 1} 个子事项结束时间必须晚于开始时间`);
    }
    if (parentStart && parentEnd && (subtask.startTime < parentStart || subtask.endTime > parentEnd)) {
      throw new Error(`第 ${index + 1} 个子事项必须落在主事项时间范围内`);
    }
  });

  const ordered = [...subtasks].sort((a, b) => a.startTime.localeCompare(b.startTime));
  ordered.forEach((subtask, index) => {
    const next = ordered[index + 1];
    if (next && overlaps(subtask.startTime, subtask.endTime, next.startTime, next.endTime)) {
      throw new Error(`子事项「${subtask.title}」与「${next.title}」存在重叠`);
    }
  });
}

function upsertTask(task) {
  if (!task.title || !task.date || !task.startTime || !task.endTime) {
    throw new Error("事项信息不完整");
  }
  if (task.endTime <= task.startTime) {
    throw new Error("结束时间必须晚于开始时间");
  }

  const existing = state.tasks.find((item) => item.id === task.id);
  if (existing) {
    task.completed = existing.completed;
    task.subtasks = task.subtasks.map((subtask) => {
      const old = existing.subtasks.find((item) => item.id === subtask.id);
      return { ...subtask, completed: old?.completed ?? subtask.completed };
    });
  }

  state.tasks = [...state.tasks.filter((item) => item.id !== task.id), task].sort(sortTasks);
  saveTasks();
}

function showConflictDialog(conflicts) {
  elements.conflictList.innerHTML = conflicts
    .map(
      (item) => `
        <div class="conflict-item">
          <strong>${escapeHtml(item.title)}</strong> 与 <strong>${escapeHtml(item.withTitle)}</strong> 时间重叠
          <div>${item.startTime} - ${item.endTime} / 对方 ${item.withStartTime} - ${item.withEndTime}</div>
        </div>
      `
    )
    .join("");
  elements.conflictDialog.showModal();

  return new Promise((resolve) => {
    elements.conflictDialog.addEventListener(
      "close",
      () => resolve(elements.conflictDialog.returnValue === "confirm"),
      { once: true }
    );
  });
}

function addSubtaskEditor(subtask = {}) {
  const row = document.createElement("div");
  row.className = "subtask-editor";
  row.dataset.id = subtask.id || "";
  row.dataset.completed = String(Boolean(subtask.completed));
  row.innerHTML = `
    <input data-field="title" type="text" placeholder="子事项名称" value="${escapeHtml(subtask.title || "")}" />
    <input data-field="start" type="time" step="60" value="${subtask.startTime || ""}" />
    <input data-field="end" type="time" step="60" value="${subtask.endTime || ""}" />
    <button type="button" class="ghost-button">移除</button>
  `;
  row.querySelector("button").addEventListener("click", () => row.remove());
  elements.subtasksList.appendChild(row);
}

function resetForm() {
  elements.taskForm.reset();
  elements.taskId.value = "";
  elements.taskDate.value = state.selectedDate;
  elements.taskReminder.value = "15";
  elements.subtasksList.innerHTML = "";
  elements.editorModeLabel.textContent = "新建";
  state.editingId = null;
}

function editTask(taskId) {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task) return;

  state.editingId = taskId;
  elements.editorModeLabel.textContent = "编辑中";
  elements.taskId.value = task.id;
  elements.taskTitle.value = task.title;
  elements.taskDate.value = task.date;
  elements.taskReminder.value = String(task.reminderMinutes);
  elements.taskStart.value = task.startTime;
  elements.taskEnd.value = task.endTime;
  elements.taskNotes.value = task.notes || "";
  elements.subtasksList.innerHTML = "";
  task.subtasks.forEach((subtask) => addSubtaskEditor(subtask));
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function deleteTask(taskId) {
  state.tasks = state.tasks.filter((item) => item.id !== taskId);
  saveTasks();
  if (state.editingId === taskId) resetForm();
  render();
}

function toggleTaskComplete(taskId) {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task) return;
  const nextValue = !task.completed;
  const shouldContinue = window.confirm(nextValue ? `确认将「${task.title}」标记为已完成？` : `确认取消「${task.title}」的完成状态？`);
  if (!shouldContinue) return;
  task.completed = nextValue;
  saveTasks();
  render();
}

function toggleAllSubtasks(taskId) {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task) return;
  task.subtasks = task.subtasks.map((subtask) => ({ ...subtask, completed: true }));
  saveTasks();
  render();
}

function detectConflictsForTask(task) {
  return state.tasks
    .filter((item) => item.date === task.date && item.id !== task.id)
    .filter((item) => overlaps(task.startTime, task.endTime, item.startTime, item.endTime))
    .map((item) => ({
      taskId: task.id,
      title: task.title,
      startTime: task.startTime,
      endTime: task.endTime,
      withTaskId: item.id,
      withTitle: item.title,
      withStartTime: item.startTime,
      withEndTime: item.endTime,
    }));
}

function collectDayConflicts(dateValue) {
  const tasks = getTasksForDate(dateValue);
  const conflicts = [];
  for (let index = 0; index < tasks.length; index += 1) {
    for (let cursor = index + 1; cursor < tasks.length; cursor += 1) {
      if (overlaps(tasks[index].startTime, tasks[index].endTime, tasks[cursor].startTime, tasks[cursor].endTime)) {
        conflicts.push({
          taskId: tasks[index].id,
          title: tasks[index].title,
          withTaskId: tasks[cursor].id,
          withTitle: tasks[cursor].title,
        });
        conflicts.push({
          taskId: tasks[cursor].id,
          title: tasks[cursor].title,
          withTaskId: tasks[index].id,
          withTitle: tasks[index].title,
        });
      }
    }
  }
  return conflicts;
}

function handleNaturalLanguage(event) {
  event.preventDefault();
  const input = elements.nlInput.value.trim();
  if (!input) return;

  addChatMessage("user", input);

  try {
    const result = parseNaturalLanguage(input);
    if (result.type === "query") {
      state.selectedDate = result.date;
      state.calendarMonth = startOfMonth(fromDateInputValue(result.date));
      render();
      addChatMessage("assistant", `${result.date} 共 ${getTasksForDate(result.date).length} 个事项，已切换到对应日期查看。`);
    } else {
      const conflicts = detectConflictsForTask(result.task);
      upsertTask(result.task);
      state.selectedDate = result.task.date;
      state.calendarMonth = startOfMonth(fromDateInputValue(result.task.date));
      render();
      addChatMessage(
        "assistant",
        `已创建「${result.task.title}」，时间 ${result.task.date} ${result.task.startTime}-${result.task.endTime}，提醒提前 ${result.task.reminderMinutes} 分钟。${
          conflicts.length > 0 ? `注意：它与 ${conflicts[0].withTitle} 存在时间冲突。` : ""
        }`
      );
    }
  } catch (error) {
    addChatMessage("assistant", error.message || "未能解析该指令，请补充日期、时间和事项名称。");
  }

  elements.nlForm.reset();
}

function parseNaturalLanguage(input) {
  if (/查看|显示|看看/.test(input)) {
    return { type: "query", date: extractDate(input) || state.selectedDate };
  }

  const date = extractDate(input) || state.selectedDate;
  const timeRange = input.match(/(\d{1,2}:\d{2})\s*[-到至]\s*(\d{1,2}:\d{2})/);
  if (!timeRange) {
    throw new Error("缺少时间区间，请使用如 09:00-10:30 的格式。");
  }

  const reminderMatch = input.match(/提前\s*(\d+)\s*分钟/);
  const reminderMinutes = reminderMatch ? Number(reminderMatch[1]) : 15;
  const splitParts = input.split(/子事项[:：]/);
  const mainText = splitParts[0]
    .replace(timeRange[0], "")
    .replace(/今天|明天|后天|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}-\d{1,2}/g, "")
    .replace(/提前\s*\d+\s*分钟提醒?/g, "")
    .trim();
  if (!mainText) {
    throw new Error("缺少事项名称。");
  }

  const subtasks = splitParts[1] ? parseNaturalLanguageSubtasks(splitParts[1]) : [];
  return {
    type: "task",
    task: {
      id: crypto.randomUUID(),
      title: mainText,
      date,
      startTime: normalizeTime(timeRange[1]),
      endTime: normalizeTime(timeRange[2]),
      notes: "通过自然语言创建",
      reminderMinutes,
      completed: false,
      subtasks,
    },
  };
}

function parseNaturalLanguageSubtasks(text) {
  return text
    .split(/[；;]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const match = item.match(/(\d{1,2}:\d{2})\s*[-到至]\s*(\d{1,2}:\d{2})\s*(.+)/);
      if (!match) {
        throw new Error(`子事项格式无法识别：${item}`);
      }
      return {
        id: crypto.randomUUID(),
        title: match[3].trim(),
        startTime: normalizeTime(match[1]),
        endTime: normalizeTime(match[2]),
        completed: false,
      };
    });
}

function extractDate(input) {
  const now = new Date();
  if (input.includes("今天")) return toDateInputValue(now);
  if (input.includes("明天")) {
    const next = new Date(now);
    next.setDate(now.getDate() + 1);
    return toDateInputValue(next);
  }
  if (input.includes("后天")) {
    const next = new Date(now);
    next.setDate(now.getDate() + 2);
    return toDateInputValue(next);
  }

  const fullMatch = input.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (fullMatch) {
    return `${fullMatch[1]}-${fullMatch[2].padStart(2, "0")}-${fullMatch[3].padStart(2, "0")}`;
  }

  const shortMatch = input.match(/(\d{1,2})-(\d{1,2})/);
  if (shortMatch) {
    return `${now.getFullYear()}-${shortMatch[1].padStart(2, "0")}-${shortMatch[2].padStart(2, "0")}`;
  }

  return null;
}

function buildHeroTitle(dateValue) {
  const date = fromDateInputValue(dateValue);
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日 · 星期${WEEKDAYS[date.getDay()]}`;
}

function buildHeroSummary(tasksForDay, dayConflicts) {
  if (tasksForDay.length === 0) return "当天暂无事项，适合提前规划并拆分关键任务。";
  const nextTask = tasksForDay.find((task) => !task.completed);
  return `共 ${tasksForDay.length} 个事项，${dayConflicts.length} 条冲突提醒。下一个待办：${nextTask ? `${nextTask.title} ${nextTask.startTime}` : "全部已完成"}`;
}

function isViewingToday() {
  const today = new Date();
  if (state.currentView === "calendar") {
    return (
      state.calendarMonth.getFullYear() === today.getFullYear() &&
      state.calendarMonth.getMonth() === today.getMonth()
    );
  }

  return state.selectedDate === toDateInputValue(today);
}

function requestNotificationPermission() {
  if (!("Notification" in window)) {
    window.alert("当前浏览器不支持桌面通知。");
    updateNotificationButton();
    return;
  }
  if (!canUseSystemNotification()) {
    updateNotificationButton();
    window.alert("当前页面不是通过 localhost 或 https 打开的。大多数浏览器不会在 file:// 页面发系统通知，请改用本地服务打开。");
    return;
  }
  Notification.requestPermission().then((permission) => {
    updateNotificationButton();
    if (permission === "granted") {
      window.alert("浏览器提醒已开启。");
      checkReminders();
      return;
    }
    if (permission === "denied") {
      window.alert("浏览器通知被拦截，后续会继续使用页面内强提醒。");
    }
  });
}

function updateNotificationButton() {
  if (!("Notification" in window)) {
    elements.notifyButton.textContent = "当前浏览器不支持提醒";
    elements.notifyButton.disabled = true;
    renderNotifyStatus("当前浏览器不支持系统通知，将仅使用页面内提醒。");
    return;
  }

  if (!canUseSystemNotification()) {
    elements.notifyButton.textContent = "需用 localhost 打开提醒";
    elements.notifyButton.disabled = false;
    renderNotifyStatus("当前是本地文件打开，系统通知通常无效。请用 `http://localhost` 或 `https://` 打开页面；页面内提醒、声音和标题闪烁仍可用。");
    return;
  }

  if (Notification.permission === "granted") {
    elements.notifyButton.textContent = "浏览器提醒已开启";
    elements.notifyButton.disabled = false;
    renderNotifyStatus("");
    return;
  }

  if (Notification.permission === "denied") {
    elements.notifyButton.textContent = "提醒被拦截，仅页面内提醒";
    elements.notifyButton.disabled = false;
    renderNotifyStatus("浏览器已拦截系统通知，请在浏览器站点权限中允许通知；当前仍会使用页面内提醒、声音和标题闪烁。");
    return;
  }

  elements.notifyButton.textContent = "开启浏览器提醒";
  elements.notifyButton.disabled = false;
  renderNotifyStatus("点击开启浏览器提醒。若你是直接双击打开页面，请改用本地服务后再授权。");
}

function startReminderLoop() {
  checkReminders();
  window.setInterval(checkReminders, 15000);
}

function checkReminders() {
  const now = new Date();
  state.tasks.forEach((task) => {
    if (task.completed) return;
    const start = combineDateTime(task.date, task.startTime);
    const remindAt = new Date(start.getTime() - task.reminderMinutes * 60 * 1000);
    const graceEnd = new Date(start.getTime() + 60 * 1000);
    const reminderKey = `${task.id}:${task.date}:${task.startTime}`;
    if (state.reminderLog[reminderKey]) return;
    if (now >= remindAt && now < graceEnd) {
      state.reminderLog[reminderKey] = true;
      const message = `事项「${task.title}」将在 ${task.startTime} 开始，请尽快准备。`;
      renderTransientAlert(message);
      playReminderSound();
      startTitleFlash(task.title);
      if ("Notification" in window && canUseSystemNotification() && Notification.permission === "granted") {
        new Notification("ChronoFlow 日程提醒", { body: message });
      }
    }
  });
}

function renderTransientAlert(message) {
  elements.globalAlert.classList.remove("hidden");
  elements.globalAlert.innerHTML = `<strong>开始前提醒：</strong> ${escapeHtml(message)}`;
  if (state.transientAlertTimer) {
    window.clearTimeout(state.transientAlertTimer);
  }
  state.transientAlertTimer = window.setTimeout(() => {
    state.transientAlertTimer = null;
    renderGlobalAlert(collectDayConflicts(state.selectedDate));
  }, 12000);
}

function renderNotifyStatus(message) {
  if (!message) {
    elements.notifyStatus.classList.add("hidden");
    elements.notifyStatus.innerHTML = "";
    return;
  }
  elements.notifyStatus.classList.remove("hidden");
  elements.notifyStatus.innerHTML = message;
}

function canUseSystemNotification() {
  if (window.isSecureContext) return true;
  return location.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
}

function prepareAudioContext() {
  try {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) return;
    const audioContext = new AudioContextCtor();
    if (audioContext.state === "suspended") {
      audioContext.resume();
    }
    state.audioContext = audioContext;
    state.audioContextReady = true;
  } catch (error) {
    state.audioContextReady = false;
  }
}

function playReminderSound() {
  if (!state.audioContextReady || !state.audioContext) return;
  const ctx = state.audioContext;
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = 880;
  gain.gain.value = 0.0001;
  oscillator.connect(gain);
  gain.connect(ctx.destination);
  const now = ctx.currentTime;
  gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
  oscillator.start(now);
  oscillator.stop(now + 0.5);
}

function startTitleFlash(taskTitle) {
  if (state.titleFlashTimer) {
    window.clearInterval(state.titleFlashTimer);
  }
  let highlighted = false;
  state.titleFlashTimer = window.setInterval(() => {
    document.title = highlighted ? state.originalTitle : `提醒: ${taskTitle}`;
    highlighted = !highlighted;
  }, 800);
  window.setTimeout(() => {
    if (state.titleFlashTimer) {
      window.clearInterval(state.titleFlashTimer);
      state.titleFlashTimer = null;
    }
    document.title = state.originalTitle;
  }, 10000);
}

function shiftSelectedDate(offset) {
  const next = fromDateInputValue(state.selectedDate);
  next.setDate(next.getDate() + offset);
  state.selectedDate = toDateInputValue(next);
  state.calendarMonth = startOfMonth(next);
  render();
}

function shiftCalendarMonth(offset) {
  const next = new Date(state.calendarMonth);
  next.setMonth(next.getMonth() + offset);
  state.calendarMonth = startOfMonth(next);
  renderCalendarView();
}

function selectCalendarDate(dateValue) {
  state.selectedDate = dateValue;
  state.currentView = "day";
  render();
}

function toggleView() {
  state.currentView = state.currentView === "day" ? "calendar" : "day";
  render();
}

function getTasksForDate(dateValue) {
  return state.tasks.filter((task) => task.date === dateValue).sort(sortTasks);
}

function sortTasks(a, b) {
  return (
    a.date.localeCompare(b.date) ||
    Number(a.completed) - Number(b.completed) ||
    a.startTime.localeCompare(b.startTime)
  );
}

function addChatMessage(role, content) {
  const node = document.createElement("div");
  node.className = `chat-item ${role}`;
  node.textContent = content;
  elements.chatLog.appendChild(node);
  elements.chatLog.scrollTop = elements.chatLog.scrollHeight;
}

function overlaps(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

function diffMinutes(start, end) {
  return toMinutes(end) - toMinutes(start);
}

function toMinutes(timeValue) {
  const [hour, minute] = timeValue.split(":").map(Number);
  return hour * 60 + minute;
}

function normalizeTime(timeValue) {
  const [hour, minute] = timeValue.split(":").map(Number);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function toDateInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function fromDateInputValue(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function combineDateTime(dateValue, timeValue) {
  const [year, month, day] = dateValue.split("-").map(Number);
  const [hour, minute] = timeValue.split(":").map(Number);
  return new Date(year, month - 1, day, hour, minute);
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function isSameDateValue(a, b) {
  return a === b;
}

function isSameDay(dateA, dateB) {
  return (
    dateA.getFullYear() === dateB.getFullYear() &&
    dateA.getMonth() === dateB.getMonth() &&
    dateA.getDate() === dateB.getDate()
  );
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

window.editTask = editTask;
window.deleteTask = deleteTask;
window.toggleTaskComplete = toggleTaskComplete;
window.toggleAllSubtasks = toggleAllSubtasks;
window.shiftCalendarMonth = shiftCalendarMonth;
window.selectCalendarDate = selectCalendarDate;

window.addEventListener("error", (event) => {
  if (event.error?.message) {
    window.alert(event.error.message);
  }
});

initialize();
