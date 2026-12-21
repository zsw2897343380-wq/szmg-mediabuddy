import TaskWork from "./TaskWork";
import ProjectTaskShare from "./ProjectTaskShare";
import { useEffect, useState } from "react";
import {
  Alert,
  App,
  Button,
  Dropdown,
  Modal,
  Empty,
  Input,
  Popconfirm,
  Segmented,
  Spin,
  Tag,
} from "antd";
import {
  FolderOpen,
  LockKeyhole,
  Pin,
  MoreHorizontal,
  Search,
  ChevronDown,
  ChevronUp,
  Plus,
  RefreshCw,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAgent, type OctopAgent } from "../../context/AgentContext";
import { projectsApi, type ProjectTemplate } from "../../api/modules/projects";
import { octopAgentsApi } from "../../api/modules/octopAgents";
import {
  octopThreadsApi,
  type OctopThread,
} from "../../api/modules/octopThreads";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { userCan } from "../../utils/permissions";
import { canManageExpert } from "../../utils/sharedExpert";
import { apiErrorMessage } from "../../utils/apiError";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import PageShell from "../../layouts/PageShell";
import {
  OctopCard,
  OctopCardGrid,
  OctopCardHeader,
  OctopCardHeaderActions,
  OctopCardIcon,
  OctopCardTitleBlock,
  OctopCardNameRow,
  OctopCardName,
} from "../../components/OctopCard";
import ProjectForm from "./ProjectForm";
import ProjectTemplates from "./ProjectTemplates";
import ProjectWorkbench, { type ProjectConfigField } from "./ProjectWorkbench";
import { projectTaskState } from "./taskState";
import styles from "./index.module.less";

function RuntimeState({ project }: { project: OctopAgent }) {
  const { t } = useTranslation();
  return (
    <Tag
      color={
        project.state === "running"
          ? "success"
          : project.state === "failed"
          ? "error"
          : "default"
      }
    >
      {t(`projects.runtime.${project.state}`, { defaultValue: project.state })}
    </Tag>
  );
}

function ProjectList() {
  const account = useCurrentUser();
  return <ProjectCatalog key={account?.id} />;
}

type CatalogAction =
  | "rename"
  | "archive"
  | "restore"
  | "leaveProject"
  | "delete";

function ProjectCatalog() {
  const { t } = useTranslation();
  const { agents, loading, error, refresh } = useAgent();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [template, setTemplate] = useState<ProjectTemplate | null>(null);
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [action, setAction] = useState<{
    project: OctopAgent;
    kind: CatalogAction;
  } | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  async function submit() {
    if (!action || busy) return;
    setBusy(true);
    try {
      const id = action.project.agent_id;
      if (action.kind === "rename")
        await projectsApi.update(id, { name: name.trim() });
      else if (action.kind === "delete") await octopAgentsApi.remove(id);
      else if (action.kind === "leaveProject" && user)
        await projectsApi.removeMember(id, user.username);
      else if (action.kind === "archive" || action.kind === "restore")
        await projectsApi.archive(id, action.kind === "archive");
      setAction(null);
      await refresh({ force: true, silent: true });
    } catch (err) {
      setFailure(apiErrorMessage(err, t("projects.operationFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [pinBusy, setPinBusy] = useState("");
  // Import the current account's browser-only pins once, preserving their order.
  useEffect(() => {
    if (!user || loading || error || !agents.length) return;
    const key = "octop.projects.pinned." + user.id;
    let cancelled = false;
    async function importPins() {
      const ids: unknown = JSON.parse(localStorage.getItem(key) || "null");
      if (!Array.isArray(ids)) return;
      for (const id of ids.reverse()) {
        if (cancelled) return;
        const project = agents.find(
          (a) => a.agent_id === id && a.kind === "project" && !a.bridge,
        );
        if (project && !project.project_pin) await projectsApi.pin(id, true);
      }
      if (!cancelled) {
        localStorage.removeItem(key);
        await refresh({ force: true, silent: true });
      }
    }
    void importPins().catch(() => {
      // Storage may be blocked. Failed imports can retry on the next visit.
    });
    return () => {
      cancelled = true;
    };
  }, [agents, user, loading, error, refresh]);
  async function togglePin(project: OctopAgent) {
    setPinBusy(project.agent_id);
    setFailure("");
    try {
      await projectsApi.pin(project.agent_id, !project.project_pin);
      await refresh({ force: true, silent: true });
    } catch (err) {
      setFailure(apiErrorMessage(err, t("projects.operationFailed"), t));
    } finally {
      setPinBusy("");
    }
  }
  function actions(project: OctopAgent): CatalogAction[] {
    const owner = canManageExpert(project, user) && userCan(user, "experts");
    const manager =
      owner ||
      project.project_role === "admin" ||
      project.project_role === "owner";
    if (project.archived) return manager ? ["restore"] : [];
    const items: CatalogAction[] = [];
    if (owner) items.push("rename");
    if (manager) items.push("archive");
    if (project.project_member && !project.is_owner) items.push("leaveProject");
    if (owner) items.push("delete");
    return items;
  }
  const projects = agents.filter(
    (agent) => agent.kind === "project" && !agent.bridge,
  );
  const visible = projects
    .filter(
      (project) =>
        Boolean(project.archived) === archived &&
        (!onlyPinned || project.project_pin) &&
        `${project.name} ${project.description ?? ""}`
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()),
    )
    .sort((a, b) => (b.project_pin || "").localeCompare(a.project_pin || ""));
  return (
    <PageShell
      title={t("projects.title")}
      subtitle={t("projects.subtitle")}
      actions={
        userCan(user, "experts") && (
          <Button
            type="primary"
            icon={<Plus size={16} />}
            onClick={() => {
              setTemplate(null);
              setCreating(true);
            }}
          >
            {t("projects.create")}
          </Button>
        )
      }
    >
      <div className={styles.toolbar}>
        <Segmented
          aria-label={t("projects.myProjects")}
          value={archived ? "archived" : "active"}
          options={["active", "archived"].map((key) => ({
            label:
              t("projects." + key) +
              " (" +
              projects.filter(
                (p) => Boolean(p.archived) === (key === "archived"),
              ).length +
              ")",
            value: key,
          }))}
          onChange={(key) => {
            setArchived(key === "archived");
            setExpanded(false);
          }}
        />
        <Input
          prefix={<Search size={15} />}
          className={styles.search}
          aria-label={t("projects.search")}
          placeholder={t("projects.search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          allowClear
        />
        <div className={styles.actions}>
          <Button
            icon={<Pin size={14} />}
            aria-pressed={onlyPinned}
            type={onlyPinned ? "primary" : "default"}
            onClick={() => setOnlyPinned(!onlyPinned)}
          >
            {t("projects.pinnedOnly")}
          </Button>
          <Button
            icon={<RefreshCw size={14} />}
            loading={loading}
            onClick={() => void refresh({ force: true })}
          >
            {t("common.refresh")}
          </Button>
        </div>
      </div>
      {failure && !action && <Alert type="error" showIcon message={failure} />}
      {error ? (
        <Alert type="error" showIcon message={error} />
      ) : loading ? (
        <Spin />
      ) : !visible.length ? (
        <Empty
          description={t(
            archived && !projects.some((p) => p.archived)
              ? "projects.archiveEmpty"
              : projects.length
              ? "projects.noResults"
              : "projects.empty",
          )}
        />
      ) : (
        <OctopCardGrid className={styles.catalog}>
          {(expanded || query.trim() ? visible : visible.slice(0, 6)).map(
            (project) => (
              <OctopCard className={styles.catalogItem} key={project.agent_id}>
                <OctopCardHeader className={styles.catalogHeader}>
                  <OctopCardIcon className={styles.projectIcon}>
                    <FolderOpen size={22} />
                  </OctopCardIcon>
                  <OctopCardTitleBlock>
                    <OctopCardNameRow>
                      <OctopCardName>
                        <Link
                          className={styles.projectName}
                          to={`/projects/${project.agent_id}`}
                        >
                          {project.name}
                        </Link>
                      </OctopCardName>
                      {project.is_shared && (
                        <Tag>{t("projects.sharedAccess")}</Tag>
                      )}
                    </OctopCardNameRow>
                    <span
                      className={styles.summary}
                      title={project.description || undefined}
                    >
                      {project.description || t("projects.noDescription")}
                    </span>
                  </OctopCardTitleBlock>
                  <OctopCardHeaderActions>
                    <Button
                      type="text"
                      size="small"
                      aria-pressed={Boolean(project.project_pin)}
                      title={t(
                        project.project_pin ? "projects.unpin" : "projects.pin",
                      )}
                      aria-label={
                        t(
                          project.project_pin
                            ? "projects.unpin"
                            : "projects.pin",
                        ) +
                        " " +
                        project.name
                      }
                      loading={pinBusy === project.agent_id}
                      disabled={Boolean(pinBusy)}
                      onClick={() => void togglePin(project)}
                      icon={
                        project.project_pin ? (
                          <Pin size={16} fill="currentColor" />
                        ) : (
                          <Pin size={16} />
                        )
                      }
                    />
                    {actions(project).length > 0 && (
                      <Dropdown
                        trigger={["click"]}
                        menu={{
                          items: actions(project).map((kind) => ({
                            key: kind,
                            label: t("projects." + kind),
                            danger: kind === "delete",
                            onClick: () => {
                              setAction({ project, kind });
                              setName(project.name);
                              setFailure("");
                            },
                          })),
                        }}
                      >
                        <Button
                          type="text"
                          size="small"
                          aria-label={t("projects.more") + " " + project.name}
                          icon={<MoreHorizontal size={17} />}
                        />
                      </Dropdown>
                    )}
                  </OctopCardHeaderActions>
                </OctopCardHeader>
              </OctopCard>
            ),
          )}
        </OctopCardGrid>
      )}
      {visible.length > 6 && !query.trim() && !loading && !error && (
        <div className={styles.expand}>
          <Button
            type="text"
            aria-expanded={expanded}
            icon={
              expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />
            }
            onClick={() => setExpanded(!expanded)}
          >
            {t(expanded ? "projects.collapseAll" : "projects.expandAll")}
          </Button>
        </div>
      )}
      {action && (
        <Modal
          open
          title={t("projects." + action.kind)}
          onCancel={() => {
            if (!busy) setAction(null);
          }}
          onOk={() => void submit()}
          confirmLoading={busy}
          okText={t(
            action.kind === "rename"
              ? "common.save"
              : "projects." + action.kind,
          )}
          cancelText={t("common.cancel")}
          okButtonProps={{
            danger: action.kind === "delete",
            disabled:
              action.kind === "rename" &&
              (!name.trim() || name.trim() === action.project.name),
          }}
        >
          {action.kind !== "rename" ? (
            <>
              <strong>{action.project.name}</strong>
              <p>{t("projects." + action.kind + "Confirm")}</p>
            </>
          ) : (
            <>
              <p>
                {t("projects.originalName")} · {action.project.name}
              </p>
              <Input
                autoFocus
                aria-label={t("projects.name")}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </>
          )}
          {failure && <Alert type="error" message={failure} />}
        </Modal>
      )}
      {!archived && (
        <ProjectTemplates
          onCreate={
            userCan(user, "experts")
              ? (selected) => {
                  setTemplate(selected);
                  setCreating(true);
                }
              : undefined
          }
        />
      )}
      {creating && (
        <ProjectForm
          template={template}
          onClose={() => setCreating(false)}
          onSaved={(project) => {
            setCreating(false);
            void refresh({ silent: true, force: true });
            navigate(`/projects/${project.agent_id}`);
          }}
        />
      )}
    </PageShell>
  );
}

function ProjectDetail({ id }: { id: string }) {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const user = useCurrentUser();
  const { refresh, setActiveAgent } = useAgent();
  const timeZone = useServerTimezone();
  const navigate = useNavigate();
  const [project, setProject] = useState<OctopAgent | null>(null);
  const [threads, setThreads] = useState<OctopThread[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState(false);
  const [initialField, setInitialField] = useState<ProjectConfigField>();
  const [busy, setBusy] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(50);

  useEffect(() => {
    let cancelled = false;
    let pending = false;
    const controller = new AbortController();
    setLoading(true);
    async function load() {
      if (pending) return;
      pending = true;
      try {
        const [row, tasks] = await Promise.all([
          projectsApi.get(id, controller.signal),
          octopThreadsApi.list(id, limit),
        ]);
        if (cancelled) return;
        if (row.kind !== "project") throw new Error(t("projects.notFound"));
        setProject(row);
        setThreads(tasks);
        setError("");
      } catch (err) {
        if (!cancelled)
          setError(apiErrorMessage(err, t("projects.loadFailed"), t));
      } finally {
        pending = false;
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 15000);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [id, limit, revision, t]);

  const canManage =
    project &&
    !project.archived &&
    canManageExpert(project, user) &&
    userCan(user, "experts");
  const visible = threads.filter((thread) =>
    (thread.title ?? t("projects.untitledTask"))
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );

  async function newTask(prompt?: string) {
    setBusy("create");
    try {
      const thread = await octopThreadsApi.create(id, { rebind: false });
      setActiveAgent(id);
      navigate(`/chat/${id}/${thread.thread_id}`, {
        state: prompt?.trim()
          ? {
              projectTask: {
                agentId: id,
                threadId: thread.thread_id,
                text: prompt.trim(),
              },
            }
          : null,
      });
      return true;
    } catch (err) {
      message.error(apiErrorMessage(err, t("projects.taskFailed"), t));
      return false;
    } finally {
      setBusy("");
    }
  }

  async function restore() {
    setBusy("restore");
    try {
      await projectsApi.archive(id, false);
      setRevision((v) => v + 1);
      void refresh({ silent: true, force: true });
    } catch (err) {
      message.error(apiErrorMessage(err, t("projects.operationFailed"), t));
    } finally {
      setBusy("");
    }
  }

  async function setRunning(running: boolean) {
    setBusy("runtime");
    try {
      await octopAgentsApi.setRunning(id, running);
      setRevision((value) => value + 1);
      void refresh({ silent: true, force: true });
    } catch (err) {
      message.error(apiErrorMessage(err, t("projects.operationFailed"), t));
    } finally {
      setBusy("");
    }
  }

  async function remove() {
    setBusy("delete");
    try {
      await octopAgentsApi.remove(id);
      void refresh({ silent: true, force: true });
      navigate("/projects");
    } catch (err) {
      message.error(apiErrorMessage(err, t("projects.operationFailed"), t));
    } finally {
      setBusy("");
    }
  }

  if (error || !project)
    return (
      <PageShell title={t("projects.title")}>
        {error ? (
          <Alert
            type="error"
            showIcon
            message={error}
            action={
              <Button onClick={() => setRevision((value) => value + 1)}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : (
          <Spin />
        )}
      </PageShell>
    );
  return (
    <>
      <ProjectWorkbench
        key={id + String(project.archived)}
        project={project}
        canManage={Boolean(canManage)}
        busy={Boolean(busy) || loading}
        onConfigure={(field) => {
          setInitialField(field);
          setEditing(true);
        }}
        onNewTask={newTask}
        onMembersChanged={() => {
          setRevision((v) => v + 1);
          void refresh({ silent: true, force: true });
        }}
        libraryUserId={canManage && !project.bridge ? user?.id : undefined}
        recentTasks={
          threads.length > 0 && (
            <section className={styles.recentTasks}>
              <h2>{t("projectWorkbench.recentTasks")}</h2>
              {threads.slice(0, 3).map((thread) => (
                <Link
                  key={thread.thread_id}
                  to={`/chat/${id}/${thread.thread_id}`}
                >
                  <span>{thread.title || t("projects.untitledTask")}</span>
                  <small>
                    {t(`projects.taskState.${projectTaskState(thread)}`)} ·{" "}
                    {formatServerDateTime(thread.last_active, timeZone)}
                  </small>
                </Link>
              ))}
            </section>
          )
        }
        runtime={
          <>
            {project.archived ? (
              <Tag>{t("projects.archived")}</Tag>
            ) : (
              <RuntimeState project={project} />
            )}
            {project.archived &&
              (project.project_role === "owner" ||
                project.project_role === "admin") && (
                <Popconfirm
                  title={t("projects.restoreConfirm")}
                  onConfirm={restore}
                  okText={t("projects.restore")}
                  cancelText={t("common.cancel")}
                >
                  <Button size="small" loading={busy === "restore"}>
                    {t("projects.restore")}
                  </Button>
                </Popconfirm>
              )}
            {canManage && (
              <Button
                size="small"
                onClick={() => void setRunning(project.state !== "running")}
                loading={busy === "runtime"}
                disabled={
                  Boolean(busy) ||
                  ["starting", "stopping"].includes(project.state)
                }
              >
                {t(
                  project.state === "running"
                    ? "projects.stop"
                    : "projects.start",
                )}
              </Button>
            )}
            {canManage && project.state === "failed" && project.last_error && (
              <Alert type="error" message={project.last_error} />
            )}
          </>
        }
        management={
          canManage && (
            <Popconfirm
              title={t("projects.deleteConfirm")}
              onConfirm={remove}
              okButtonProps={{ danger: true }}
              okText={t("common.delete")}
              cancelText={t("common.cancel")}
            >
              <Button
                danger
                type="text"
                loading={busy === "delete"}
                disabled={Boolean(busy)}
              >
                {t("projects.delete")}
              </Button>
            </Popconfirm>
          )
        }
        tasks={
          <>
            <p className={styles.privacy}>
              <LockKeyhole size={14} />
              {t("projects.privacyHint")}
            </p>
            {!project.is_shared && canManage && (
              <p className={styles.privacy}>
                {t("projects.shareRequiresAccess")}
              </p>
            )}
            <div className={styles.toolbar}>
              <h2 className={styles.sectionTitle}>{t("projects.tasks")}</h2>

              <Input
                className={styles.search}
                aria-label={t("projects.searchTasks")}
                placeholder={t("projects.searchTasks")}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                allowClear
              />
            </div>
            {!visible.length ? (
              <Empty
                description={t(
                  query ? "projects.noResults" : "projects.noTasks",
                )}
              />
            ) : (
              <ul className={styles.tasks}>
                {visible.map((thread) => (
                  <li className={styles.task} key={thread.thread_id}>
                    <div className={styles.taskBody}>
                      <Link
                        className={styles.taskTitle}
                        to={`/chat/${id}/${thread.thread_id}`}
                      >
                        {thread.title || t("projects.untitledTask")}
                      </Link>
                      <div className={styles.taskMeta}>
                        <Tag
                          color={
                            thread.awaiting_user
                              ? "warning"
                              : thread.turn_active
                              ? "processing"
                              : "default"
                          }
                        >
                          {t(`projects.taskState.${projectTaskState(thread)}`)}
                        </Tag>
                        <span>
                          {t(
                            thread.task_assigned
                              ? "projectWork.assigned"
                              : thread.contributed
                              ? thread.owned && !thread.recipient_ids?.length
                                ? "projectSharing.everyone"
                                : "projects.sharedTask"
                              : "projects.privateTask",
                          )}
                        </span>
                        {thread.lead_name && (
                          <span>
                            {t("projectWork.lead")} · {thread.lead_name}
                          </span>
                        )}
                        {thread.review_status && (
                          <Tag
                            color={
                              thread.review_status === "final"
                                ? "green"
                                : thread.review_status === "return"
                                ? "orange"
                                : "blue"
                            }
                          >
                            {t(
                              "projectWork." +
                                {
                                  submit: "pending",
                                  return: "returnedShort",
                                  withdraw: "draftOnly",
                                  final: "approved",
                                }[thread.review_status],
                            )}
                          </Tag>
                        )}
                        <span>
                          {formatServerDateTime(thread.last_active, timeZone)}
                        </span>
                      </div>
                    </div>
                    <TaskWork
                      project={id}
                      thread={thread}
                      refresh={() => setRevision((n) => n + 1)}
                    />
                    {!project.archived &&
                      project.project_role !== "viewer" &&
                      thread.owned === true &&
                      (project.is_shared || thread.contributed) && (
                        <ProjectTaskShare
                          projectId={id}
                          thread={thread}
                          disabled={Boolean(busy)}
                          onChange={(contributed, recipient_ids) =>
                            setThreads((rows) =>
                              rows.map((row) =>
                                row.thread_id === thread.thread_id
                                  ? { ...row, contributed, recipient_ids }
                                  : row,
                              ),
                            )
                          }
                        />
                      )}
                  </li>
                ))}
              </ul>
            )}
            {threads.length >= limit && (
              <Button onClick={() => setLimit((value) => value + 50)}>
                {t("projects.loadMore")}
              </Button>
            )}
          </>
        }
      />
      {editing && project && canManage && (
        <ProjectForm
          project={project}
          initialField={initialField}
          onClose={() => setEditing(false)}
          onSaved={(updated) => {
            setEditing(false);
            setProject(updated);
            setRevision((value) => value + 1);
            void refresh({ silent: true, force: true });
          }}
        />
      )}
    </>
  );
}

export default function ProjectsPage() {
  const { projectId } = useParams();
  return projectId ? (
    <ProjectDetail key={projectId} id={projectId} />
  ) : (
    <ProjectList />
  );
}
