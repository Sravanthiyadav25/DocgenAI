import { useCallback, useEffect, useState } from "react";
import { api, apiErrorMessage } from "../api/client";
import { useToast } from "../components/Toast";
import { Inbox } from "../components/icons";
import { EmptyState, LoadingRow } from "../components/ui/Primitives";
import type { Comment } from "../types";

interface CommentsPanelProps {
  documentId: string;
  sectionKeys: string[];
  currentUserId: string | null;
}

function labelFor(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Groups comments by section, keeping an "General" bucket for unkeyed ones. */
function groupBySection(
  comments: Comment[],
): Array<{ key: string; label: string; items: Comment[] }> {
  const groups = new Map<string, Comment[]>();
  for (const comment of comments) {
    const key = comment.section_key ?? "";
    const bucket = groups.get(key);
    if (bucket) bucket.push(comment);
    else groups.set(key, [comment]);
  }
  return [...groups.entries()]
    .map(([key, items]) => ({
      key,
      label: key ? labelFor(key) : "General",
      items,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export default function CommentsPanel({
  documentId,
  sectionKeys,
  currentUserId,
}: CommentsPanelProps) {
  const toast = useToast();
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sectionKey, setSectionKey] = useState("");
  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadComments = useCallback(async () => {
    setError(null);
    try {
      const { data } = await api.get<Comment[]>(`/documents/${documentId}/comments`);
      setComments(data);
    } catch (err) {
      const message = apiErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [documentId, toast]);

  useEffect(() => {
    loadComments();
  }, [loadComments]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || submitting) return;

    setSubmitting(true);
    try {
      const { data } = await api.post<Comment>(`/documents/${documentId}/comments`, {
        section_key: sectionKey || null,
        comment_text: text,
      });
      setComments((prev) => [...prev, data]);
      setDraft("");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(commentId: string) {
    if (deletingId) return;
    setDeletingId(commentId);
    try {
      await api.delete(`/documents/${documentId}/comments/${commentId}`);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  }

  const groups = groupBySection(comments);
  const canSubmit = draft.trim().length > 0 && !submitting;

  return (
    <section className="comments-panel">
      <div className="comments-panel-head">
        <h2>Comments</h2>
        <span className="muted">{comments.length}</span>
      </div>

      <form className="comment-form" onSubmit={handleSubmit}>
        <select
          className="comment-section-select"
          value={sectionKey}
          onChange={(e) => setSectionKey(e.target.value)}
          aria-label="Section"
        >
          <option value="">General (no section)</option>
          {sectionKeys.map((key) => (
            <option key={key} value={key}>
              {labelFor(key)}
            </option>
          ))}
        </select>
        <textarea
          className="comment-input"
          placeholder="Leave a comment..."
          rows={3}
          maxLength={5000}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={!canSubmit}>
          {submitting ? "Posting..." : "Post comment"}
        </button>
      </form>

      {loading && <LoadingRow label="Loading comments…" />}

      {!loading && error && (
        <div className="alert alert-error">
          {error}
          <button type="button" className="btn btn-sm" onClick={loadComments}>
            Try again
          </button>
        </div>
      )}

      {!loading && !error && comments.length === 0 && (
        <EmptyState
          icon={Inbox}
          title="No comments yet"
          message="Start the discussion above."
        />
      )}

      {!loading &&
        groups.map((group) => (
          <div className="comment-group" key={group.key || "general"}>
            <h3 className="comment-group-title">{group.label}</h3>
            {group.items.map((comment) => {
              const mine = currentUserId !== null && comment.user_id === currentUserId;
              return (
                <article className="comment" key={comment.id}>
                  <header className="comment-head">
                    <span className="comment-author">{comment.user_name ?? "Unknown"}</span>
                    <time className="comment-time" dateTime={comment.created_at}>
                      {new Date(comment.created_at).toLocaleString()}
                    </time>
                  </header>
                  <p className="comment-text">{comment.comment_text}</p>
                  {mine && (
                    <button
                      type="button"
                      className="comment-delete"
                      onClick={() => handleDelete(comment.id)}
                      disabled={deletingId === comment.id}
                    >
                      {deletingId === comment.id ? "Deleting..." : "Delete"}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        ))}
    </section>
  );
}