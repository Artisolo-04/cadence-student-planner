import EmptyState from "../../components/ui/EmptyState";
import { EMPTY_PREVIEW } from "../../lib/emptyPreview";
import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardList, Plus } from "lucide-react";
import api from "../../lib/api";
import notify from "../../lib/notify";
import Button from "../../components/ui/Button";
import HomeworkList from "./HomeworkList";
import HomeworkSkeleton from "./HomeworkSkeleton";
import { readHomeworkListShape, saveHomeworkListShape } from "./homeworkListShape";
import HomeworkFormModal from "./HomeworkFormModal";

export default function HomeworkPage() {
  const [view, setView] = useState("loading");
  const [homework, setHomework] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editingHomework, setEditingHomework] = useState(null);
  const reqRef = useRef(0);
  const okRef = useRef(false);

  useEffect(() => {
    loadAll();
  }, []);

  async function loadAll() {
    const reqId = ++reqRef.current;
    let nextView = "empty";
    try {
      const [homeworkRes, subjectsRes] = await Promise.all([
        api.get("/homework"),
        api.get("/subjects"),
      ]);
      if (reqId !== reqRef.current) return;
      okRef.current = true;
      setHomework((prev) => {
          const old = new Map(prev.map((h) => [h.id, h]));
          return homeworkRes.data.map((n) => {
            const p = old.get(n.id);
            return p && JSON.stringify(p) === JSON.stringify(n) ? p : n;
          });
        });
      setSubjects(subjectsRes.data.subjects);
      nextView = homeworkRes.data.length === 0 || EMPTY_PREVIEW ? "empty" : "list";
    } catch (err) {
      console.error("Load homework error:", err);
    } finally {
      if (reqId === reqRef.current) setView(nextView);
    }
  }

  function startCreate() {
    setEditingHomework(null);
    setFormOpen(true);
  }

  function startEdit(item) {
    setEditingHomework(item);
    setFormOpen(true);
  }

  async function handleFormSubmit(payload) {
    const editing = Boolean(editingHomework);
    if (editing) {
      await api.patch(`/homework/${editingHomework.id}`, payload);
    } else {
      await api.post("/homework", payload);
    }
    await loadAll();
    notify.success(editing ? "Homework updated" : "Homework added");
  }

  // Re-creates a deleted item (new id; the server assigns its position)
  async function restoreHomework(item) {
    await api.post("/homework", {
      subjectId: item.subject_id != null ? Number(item.subject_id) : null,
      title: item.title,
      notes: item.notes ?? "",
      dueDate: String(item.due_date).slice(0, 10),
      priority: item.priority,
      status: item.status,
    });
    await loadAll();
  }

  async function handleDelete(id) {
    const item = homework.find((h) => h.id === id);
    const title = item?.title && item.title.length > 48 ? item.title.slice(0, 48) + "…" : item?.title;
    try {
      await api.delete(`/homework/${id}`);
      await loadAll();
    } catch (err) {
      notify.fromError(err, "Couldn't delete homework");
      throw err;
    }
    if (!item) {
      notify.success("Homework deleted");
      return;
    }
    notify.undo(
      "Homework deleted",
      async () => {
        try {
          await restoreHomework(item);
          notify.success("Homework restored", { description: title });
        } catch (err) {
          notify.fromError(err, "Couldn't restore homework");
        }
      },
      { id: `hw-del-${id}`, description: title, duration: 7000 }
    );
  }

  // Raw call, no toast: used by the Undo action so it can't chain more Undo toasts
  async function applyStatus(id, status) {
    await api.patch(`/homework/${id}/status`, { status });
    await loadAll();
  }

  async function handleStatusChange(id, status) {
    const prev = homework.find((h) => h.id === id)?.status;
    try {
      await applyStatus(id, status);
    } catch (err) {
      notify.fromError(err, "Couldn't update the status");
      throw err;
    }
    if (!prev || prev === status) return;
    notify.undo(status === "done" ? "Marked as done" : "Status updated", () => {
      applyStatus(id, prev).catch((err) => notify.fromError(err, "Couldn't undo"));
    }, { id: `hw-status-${id}` });
  }

  async function handleReorder(id, status, position) {
    setHomework((current) =>
      current.map((h) => (h.id === id ? { ...h, status, position } : h))
    );
    try {
      await api.patch(`/homework/${id}/position`, { status, position });
    } catch (err) {
      console.error("Reorder failed, reloading:", err);
      notify.fromError(err, "Couldn't move the task");
      await loadAll();
    }
  }

  async function handleToggleDone(item) {
    const nextStatus = item.status === "done" ? "todo" : "done";
    await handleStatusChange(item.id, nextStatus);
  }

  // Keep the remembered skeleton shape in sync with real data (load, create, edit, delete).
  useEffect(() => {
    if (view === "loading" || !okRef.current || EMPTY_PREVIEW) return;
    saveHomeworkListShape(homework);
  }, [homework, view]);

  // Stable callbacks so memoized rows don't re-render; always call the latest handlers
  const latest = useRef({});
  latest.current = { startEdit, handleToggleDone, handleStatusChange };
  const stable = useMemo(
    () => ({
      onEdit: (item) => latest.current.startEdit(item),
      onToggleDone: (item) => latest.current.handleToggleDone(item),
      onStatusChange: (id, status) => latest.current.handleStatusChange(id, status),
    }),
    []
  );

  const loading = view === "loading";
  const savedShape = loading ? readHomeworkListShape() : null;
  // Remembered as empty: show the real empty state right away, no skeleton rows.
  const guessEmpty = Array.isArray(savedShape) && savedShape.length === 0;

  if (loading && !guessEmpty) {
    return <HomeworkSkeleton shape={savedShape} />;
  }

  return (
    <>
      {view === "list" ? (
        <HomeworkList
          homework={homework}
          subjects={subjects}
          onAddNew={startCreate}
          onEdit={stable.onEdit}
          onDelete={handleDelete}
          onToggleDone={stable.onToggleDone}
          onStatusChange={stable.onStatusChange}
          onReorder={handleReorder}
        />
      ) : (
        <EmptyState
          className="h-full"
          icon={ClipboardList}
          title="No homework yet"
          body="Add your assignments and keep track of due dates."
          action={
            <Button onClick={startCreate}>
              <Plus size={16} />
              Add homework
            </Button>
          }
        />
      )}

      <HomeworkFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        homework={editingHomework}
        subjects={subjects}
        onSubmit={handleFormSubmit}
      />
    </>
  );
}
