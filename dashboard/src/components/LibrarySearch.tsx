import { useState } from "react";
import { Button, Input, Modal, Select, Space, Checkbox, Alert } from "antd";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  passages,
  readPassage,
  type Passage,
  type DraftDetails,
} from "../api/modules/drafts";
import { useCurrentUser } from "../hooks/useCurrentUser";
import { useAgent } from "../context/AgentContext";
import { apiErrorMessage } from "../utils/apiError";
import { useServerTimezone } from "../hooks/useServerTimezone";
import { formatServerDateTime } from "../utils/formatMessageTime";

export default function LibrarySearch({
  project,
  folder,
}: {
  project?: string;
  folder?: string | null;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false),
    [q, setQ] = useState(""),
    [scope, setScope] = useState("all"),
    [author, setAuthor] = useState(""),
    [ext, setExt] = useState(""),
    [days, setDays] = useState(""),
    [hits, setHits] = useState<Passage[]>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [page, setPage] = useState(0),
    [doc, setDoc] = useState<DraftDetails>(),
    [selected, setSelected] = useState<Passage>(),
    [pin, setPin] = useState(false);
  const [semantic, setSemantic] = useState(false),
    [picked, setPicked] = useState<Passage[]>([]);
  const user = useCurrentUser(),
    { activeAgent: active, agents } = useAgent(),
    activeAgent = active ?? agents?.[0],
    navigate = useNavigate(),
    zone = useServerTimezone();
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(apiErrorMessage(e, t("library.actionFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  function find(index: number) {
    if (!q.trim() || busy) return;
    const params = new URLSearchParams({
      q: q.trim(),
      author,
      extension: ext,
      offset: String(index * 10),
      limit: "10",
    });
    if (semantic) params.set("semantic", "true");
    if (index === 0) setPicked([]);
    if (days && Number(days) > 0)
      params.set(
        "since",
        String(Math.floor(Date.now() / 1000 - Number(days) * 86400)),
      );
    if (project) params.set("project_id", project);
    else if (scope === "folder" && folder) params.set("folder", folder);
    else params.set("scope", scope);
    setHits(undefined);
    void run(async () => {
      setHits(await passages(params));
      setPage(index);
    });
  }
  function read(hit: Passage, offset: number) {
    void run(async () => {
      setDoc(await readPassage(hit.id, hit.project_id, hit.version_id, offset));
      setSelected(hit);
    });
  }
  return (
    <>
      <Button onClick={() => setOpen(true)}>{t("revision.search")}</Button>
      <Modal
        width={760}
        open={open}
        title={doc?.title || t("revision.search")}
        onCancel={() => {
          setOpen(false);
          setPicked([]);
          setDoc(undefined);
          setHits(undefined);
        }}
        footer={null}
      >
        <Space direction="vertical" size="middle" style={{ width: "100%" }}>
          {error && <Alert type="error" message={error} />}
          {doc && selected ? (
            <>
              <Space wrap>
                <Button onClick={() => setDoc(undefined)}>
                  {t("mediaReference.back")}
                </Button>
                <Button
                  disabled={busy || !doc.offset}
                  onClick={() => read(selected, Math.max(0, doc.offset - 4000))}
                >
                  {t("revision.prev")}
                </Button>
                <span>
                  {doc.offset + 1}–{doc.offset + doc.content.length} /{" "}
                  {doc.total}
                </span>
                <Button
                  disabled={busy || !doc.next_offset}
                  onClick={() => read(selected, doc.next_offset!)}
                >
                  {t("revision.next")}
                </Button>
              </Space>
              <pre
                style={{
                  maxHeight: "45vh",
                  whiteSpace: "pre-wrap",
                  overflow: "auto",
                }}
              >
                {doc.content}
              </pre>
              <Space wrap>
                <Checkbox
                  checked={pin}
                  onChange={(e) => setPin(e.target.checked)}
                >
                  {t("revision.pin")} V{selected.revision}
                </Checkbox>
                <Button
                  type="primary"
                  disabled={!activeAgent || !user}
                  onClick={() =>
                    navigate("/chat/" + activeAgent!.agent_id, {
                      state: {
                        newChat: true,
                        librarySources: {
                          userId: user!.id,
                          sources: [
                            {
                              id: selected.id,
                              name: selected.name,
                              projectId: project,
                              pinnedVersion: pin ? doc.version_id : undefined,
                              offset: doc.offset,
                            },
                          ],
                        },
                      },
                    })
                  }
                >
                  {t("revision.reference")}
                </Button>
              </Space>
            </>
          ) : (
            <>
              <Input.Search
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t("revision.ask")}
                onSearch={() => find(0)}
                loading={busy}
                enterButton={t("library.search")}
              />
              <Space wrap>
                <Checkbox
                  checked={semantic}
                  onChange={(e) => setSemantic(e.target.checked)}
                >
                  {t("revision.semantic")}
                </Checkbox>
                {!project && (
                  <Select
                    value={scope}
                    onChange={setScope}
                    style={{ width: 155 }}
                    options={[
                      "all",
                      "mine",
                      "shared",
                      ...(folder ? ["folder"] : []),
                    ].map((value) => ({
                      value,
                      label: t("revision." + value),
                    }))}
                  />
                )}
                <Input
                  style={{ width: 150 }}
                  placeholder={t("revision.author")}
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                />
                <Input
                  style={{ width: 100 }}
                  placeholder={t("revision.format")}
                  value={ext}
                  onChange={(e) => setExt(e.target.value)}
                />
                <Input
                  style={{ width: 118 }}
                  type="number"
                  min={1}
                  placeholder={t("revision.days")}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
              </Space>
              {picked.length > 0 && (
                <Button
                  type="primary"
                  disabled={!activeAgent || !user}
                  onClick={() =>
                    navigate("/chat/" + activeAgent!.agent_id, {
                      state: {
                        newChat: true,
                        librarySources: {
                          userId: user!.id,
                          sources: picked.map((h) => ({
                            id: h.id,
                            name: h.name,
                            projectId: project,
                            pinnedVersion: h.version_id,
                            offset: h.passage_start,
                          })),
                        },
                      },
                    })
                  }
                >
                  {t("revision.combine", { n: picked.length })}
                </Button>
              )}
              {hits?.length === 0 && t("revision.noHits")}
              {hits?.map((h) => (
                <div
                  key={h.id}
                  style={{ borderBottom: "1px solid #8883", paddingBottom: 12 }}
                >
                  <Checkbox
                    aria-label={h.name}
                    checked={picked.some((x) => x.id === h.id)}
                    disabled={
                      picked.length >= 8 && !picked.some((x) => x.id === h.id)
                    }
                    onChange={(e) =>
                      setPicked(
                        e.target.checked
                          ? [...picked, h]
                          : picked.filter((x) => x.id !== h.id),
                      )
                    }
                  />
                  <Button
                    type="link"
                    disabled={busy}
                    onClick={() => read(h, h.passage_start)}
                  >
                    {h.name}
                  </Button>
                  <small>
                    {t("revision." + h.match)} · V{h.revision} · {h.author} ·{" "}
                    {formatServerDateTime(h.updated_at, zone)} ·{" "}
                    {t("revision.line", { n: h.paragraph })}
                  </small>
                  <div style={{ overflowWrap: "anywhere" }}>{h.snippet}</div>
                </div>
              ))}
              {hits && (
                <Space>
                  <Button
                    disabled={!page || busy}
                    onClick={() => find(page - 1)}
                  >
                    {t("revision.prev")}
                  </Button>
                  <Button
                    disabled={hits.length < 10 || busy}
                    onClick={() => find(page + 1)}
                  >
                    {t("revision.next")}
                  </Button>
                </Space>
              )}
            </>
          )}
        </Space>
      </Modal>
    </>
  );
}
