import { useEffect, useState } from "react";
import {
  Alert,
  App,
  Button,
  Collapse,
  Empty,
  Input,
  Popconfirm,
  Spin,
  Tag,
} from "antd";
import {
  ArrowLeft,
  FolderOpen,
  LockKeyhole,
  Plus,
  RefreshCw,
  Settings,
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
  OctopCardIcon,
  OctopCardTitleBlock,
  OctopCardNameRow,
  OctopCardName,
  OctopCardId,
  OctopCardDesc,
  OctopCardFooter,
  OctopCardFooterStart,
  OctopCardFooterRight,
} from "../../components/OctopCard";
import ProjectForm from "./ProjectForm";
import ProjectTemplates from "./ProjectTemplates";
import ProjectGuide from "./ProjectGuide";
import ProjectPlanning from "./ProjectPlanning";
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
  const { t } = useTranslation();
  const { agents, loading, error, refresh } = useAgent();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [template, setTemplate] = useState<ProjectTemplate | null>(null);
  const [query, setQuery] = useState("");
  const projects = agents.filter(
    (agent) => agent.kind === "project" && !agent.bridge,
  );
  const visible = projects.filter((project) =>
    `${project.name} ${project.description ?? ""}`
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );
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
      <h2 className={styles.sectionTitle}>{t("projects.myProjects")}</h2>
      <div className={styles.toolbar}>
        <Input
          className={styles.search}
          aria-label={t("projects.search")}
          placeholder={t("projects.search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          allowClear
        />
        <Button
          icon={<RefreshCw size={14} />}
          loading={loading}
          onClick={() => void refresh({ force: true })}
        >
          {t("common.refresh")}
        </Button>
      </div>
      {error ? (
        <Alert type="error" showIcon message={error} />
      ) : loading ? (
        <Spin />
      ) : !visible.length ? (
        <Empty
          description={t(
            projects.length ? "projects.noResults" : "projects.empty",
          )}
        />
      ) : (
        <OctopCardGrid>
          {visible.map((project) => (
            <OctopCard key={project.agent_id}>
              <OctopCardHeader>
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
                    <RuntimeState project={project} />
                  </OctopCardNameRow>
                  <OctopCardId value={project.agent_id} />
                </OctopCardTitleBlock>
              </OctopCardHeader>
              <OctopCardDesc>
                {project.description || t("projects.noDescription")}
              </OctopCardDesc>
              <OctopCardFooter>
                <OctopCardFooterStart>
                  <span className={styles.muted}>
                    {t(
                      project.visibility === "groups"
                        ? "projects.groupAccess"
                        : project.is_shared
                        ? "projects.sharedAccess"
                        : "projects.privateAccess",
                    )}
                  </span>
                </OctopCardFooterStart>
                <OctopCardFooterRight>
                  <Link to={`/projects/${project.agent_id}`}>
                    {t("projects.open")}
                  </Link>
                </OctopCardFooterRight>
              </OctopCardFooter>
            </OctopCard>
          ))}
        </OctopCardGrid>
      )}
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
    project && canManageExpert(project, user) && userCan(user, "experts");
  const visible = threads.filter((thread) =>
    (thread.title ?? t("projects.untitledTask"))
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );

  async function newTask(prefillInput?: string) {
    setBusy("create");
    try {
      const thread = await octopThreadsApi.create(id, { rebind: false });
      setActiveAgent(id);
      navigate(`/chat/${id}/${thread.thread_id}`, { state: { prefillInput } });
    } catch (err) {
      message.error(apiErrorMessage(err, t("projects.taskFailed"), t));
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

  async function shareTask(thread: OctopThread) {
    setBusy(thread.thread_id);
    try {
      await octopThreadsApi.patch(id, thread.thread_id, {
        contributed: !thread.contributed,
      });
      setThreads((rows) =>
        rows.map((row) =>
          row.thread_id === thread.thread_id
            ? { ...row, contributed: !thread.contributed }
            : row,
        ),
      );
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

  return (
    <PageShell
      title={project?.name ?? t("projects.title")}
      subtitle={project?.description ?? undefined}
      actions={
        <div className={styles.actions}>
          <Button
            icon={<ArrowLeft size={14} />}
            onClick={() => navigate("/projects")}
          >
            {t("projects.back")}
          </Button>
          {canManage && !error && (
            <Button
              icon={<Settings size={14} />}
              onClick={() => setEditing(true)}
              disabled={loading || Boolean(busy)}
            >
              {t("projects.configure")}
            </Button>
          )}
        </div>
      }
    >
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
      ) : loading ? (
        <Spin />
      ) : (
        project && (
          <>
            <div className={styles.toolbar}>
              <div className={styles.actions}>
                <RuntimeState project={project} />
                {canManage && (
                  <Button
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
              </div>
              <Button
                type="primary"
                icon={<Plus size={16} />}
                onClick={() => void newTask()}
                loading={busy === "create"}
                disabled={Boolean(busy) || project.state !== "running"}
              >
                {t("projects.newTask")}
              </Button>
            </div>
            {project.state !== "running" && (
              <Alert
                type={project.state === "failed" ? "error" : "info"}
                showIcon
                message={t("projects.stoppedHint")}
                description={
                  canManage && project.last_error
                    ? project.last_error
                    : undefined
                }
                className={styles.notice}
              />
            )}
            <p className={styles.privacy}>
              <LockKeyhole size={14} />
              {t("projects.privacyHint")}
            </p>
            {!project.is_shared && canManage && (
              <p className={styles.privacy}>
                {t("projects.shareRequiresAccess")}
              </p>
            )}
            <Collapse
              className={styles.notice}
              items={[
                {
                  key: "instructions",
                  label: t("projects.instructions"),
                  children: (
                    <div className={styles.instructions}>
                      {project.system_prompt || t("projects.noInstructions")}
                    </div>
                  ),
                },
              ]}
            />
            {typeof project.config?.project_template_id === "string" && (
              <ProjectGuide
                projectId={id}
                templateId={project.config.project_template_id}
                canEdit={Boolean(canManage) && project.state === "running"}
                onStart={(prompt) => void newTask(prompt)}
                busy={Boolean(busy) || project.state !== "running"}
              />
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
                            thread.contributed
                              ? "projects.sharedTask"
                              : "projects.privateTask",
                          )}
                        </span>
                        <span>
                          {formatServerDateTime(thread.last_active, timeZone)}
                        </span>
                      </div>
                    </div>
                    {thread.owned === true &&
                      (project.is_shared || thread.contributed) && (
                        <Popconfirm
                          title={t(
                            thread.contributed
                              ? "projects.unshareConfirm"
                              : "projects.shareConfirm",
                          )}
                          onConfirm={() => shareTask(thread)}
                          okText={t("common.confirm")}
                          cancelText={t("common.cancel")}
                        >
                          <Button
                            className={styles.taskAction}
                            size="small"
                            disabled={Boolean(busy)}
                            loading={busy === thread.thread_id}
                          >
                            {t(
                              thread.contributed
                                ? "projects.unshare"
                                : "projects.share",
                            )}
                          </Button>
                        </Popconfirm>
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
            <ProjectPlanning key={id} projectId={id} />
            {canManage && (
              <div className={styles.sectionTitle}>
                <Popconfirm
                  title={t("projects.deleteConfirm")}
                  onConfirm={remove}
                  okButtonProps={{ danger: true }}
                  okText={t("common.delete")}
                  cancelText={t("common.cancel")}
                >
                  <Button
                    danger
                    loading={busy === "delete"}
                    disabled={Boolean(busy)}
                  >
                    {t("projects.delete")}
                  </Button>
                </Popconfirm>
              </div>
            )}
          </>
        )
      )}
      {editing && project && (
        <ProjectForm
          project={project}
          onClose={() => setEditing(false)}
          onSaved={(updated) => {
            setEditing(false);
            setProject(updated);
            setRevision((value) => value + 1);
            void refresh({ silent: true, force: true });
          }}
        />
      )}
    </PageShell>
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
