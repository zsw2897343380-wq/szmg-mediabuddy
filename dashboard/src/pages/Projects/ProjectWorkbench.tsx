import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import { Alert, Badge, Button, Drawer, Input, Spin, Tabs } from "antd";
import {
  ArrowUp,
  FolderOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Settings,
} from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { OctopAgent } from "../../context/AgentContext";
import { useIsMobile } from "../../hooks/useIsMobile";
import { isImeComposing } from "../../utils/ime";
import { useMediaReference } from "../../components/MediaReference";
import { referenceSources } from "../../api/modules/referenceSources";
import {
  projectLibraryApi,
  type ProjectLibraryItem,
} from "../../api/modules/projectLibrary";
import ProjectLibrary from "./ProjectLibrary";
import LibraryArtifacts from "../Library/LibraryArtifacts";
import ProjectMembers from "./ProjectMembers";
import { CommentIndex, RecentComments } from "./CommentIndex";
import Discussion from "./Discussion";
import ProjectEvents from "./ProjectEvents";
import ProjectPlanning from "./ProjectPlanning";
import ProjectGuide from "./ProjectGuide";
import styles from "./ProjectWorkbench.module.less";

const WorkspaceDrawer = lazy(
  () => import("../Agent/Workspace/components/WorkspaceDrawer"),
);
export type ProjectConfigField =
  | "name"
  | "system_prompt"
  | "default_model"
  | "mcp_servers"
  | "knowledge_base_ids"
  | "skill_package_ids"
  | "access";

export default function ProjectWorkbench({
  project,
  canManage,
  busy,
  tasks,
  runtime,
  management,
  onConfigure,
  onNewTask,
  libraryUserId,
  recentTasks,
  onMembersChanged,
}: {
  onMembersChanged?: () => void;
  libraryUserId?: number;
  recentTasks?: ReactNode;
  project: OctopAgent;
  canManage: boolean;
  busy: boolean;
  tasks: ReactNode;
  runtime: ReactNode;
  management: ReactNode;
  onConfigure: (field?: ProjectConfigField) => void;
  onNewTask: (prompt?: string) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const location = useLocation();
  const [tab, setTab] = useState(
    location.state?.projectTab === "plans"
      ? "plans"
      : location.state?.projectTab === "tasks"
      ? "tasks"
      : "activity",
  );
  const [unread, setUnread] = useState(0);
  const [openMembers, setOpenMembers] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [reading, setReading] = useState(false);
  const reference = useMediaReference(
    libraryUserId,
    setDraft,
    creating || reading || busy,
    undefined,
    project.agent_id,
    { id: project.agent_id, name: project.name },
  );
  const latestAdd = useRef(reference.add);
  latestAdd.current = reference.add;
  function attach(item: Parameters<typeof reference.add>[0]) {
    const reason = latestAdd.current(item);
    setNotice(
      reason ? { type: "error", text: t("mediaReference." + reason) } : null,
    );
  }
  async function attachFile(source: string | ProjectLibraryItem) {
    if (reading || creating) return;
    setReading(true);
    try {
      const shared = typeof source !== "string";
      const doc = shared
        ? await projectLibraryApi.reference(project.agent_id, source.id)
        : await referenceSources.document(project.agent_id, source);
      attach({
        kind: "project",
        sourceId: shared
          ? `project-library:${project.agent_id}:${source.id}`
          : project.agent_id + "/" + source,
        title: shared ? source.name : doc.title,
        fields: {
          [t("mediaReference.source")]:
            project.name + " / " + (shared ? source.name : source),
          [t(
            doc.truncated ? "mediaReference.excerpt" : "mediaReference.content",
          )]: doc.content,
        },
      });
    } catch {
      setNotice({ type: "error", text: t("mediaReference.failed") });
    } finally {
      setReading(false);
    }
  }
  const submitting = useRef(false);
  const readOnly =
    Boolean(project.archived) || project.project_role === "viewer";
  const ready = project.state === "running" && !readOnly;
  const templateId = project.config?.project_template_id;
  const configure = (field?: ProjectConfigField) => {
    setConfigOpen(false);
    onConfigure(field);
  };
  async function createTask() {
    if (
      submitting.current ||
      busy ||
      !ready ||
      reading ||
      reference.blocked ||
      (reference.card && !draft.trim())
    )
      return;
    submitting.current = true;
    setCreating(true);
    try {
      if (await onNewTask(reference.format(draft.trim()) || undefined)) {
        setDraft("");
        reference.reset();
      }
    } finally {
      submitting.current = false;
      setCreating(false);
    }
  }
  const resources: {
    field: ProjectConfigField;
    title: string;
    description: string;
    count?: number;
  }[] = [
    {
      field: "system_prompt",
      title: t("projects.instructions"),
      description: project.system_prompt || t("projects.noInstructions"),
    },
    {
      field: "mcp_servers",
      title: t("experts.connectorsLabel"),
      description: t("projectWorkbench.connectorsHint"),
      count: project.mcp_servers?.length ?? 0,
    },
    {
      field: "default_model",
      title: t("experts.defaultModelLabel"),
      description: project.default_model || t("experts.defaultModelAuto"),
    },
    {
      field: "skill_package_ids",
      title: t("experts.skillPackagesLabel"),
      description: t("projectWorkbench.skillsHint"),
      count: project.skill_package_ids?.length ?? 0,
    },
    {
      field: "knowledge_base_ids",
      title: t("experts.knowledgeBasesLabel"),
      description: t("projectWorkbench.knowledgeHint"),
      count: project.knowledge_base_ids?.length ?? 0,
    },
  ];
  const configuration = (
    <div className={styles.configContent}>
      <div className={styles.runtime}>{runtime}</div>
      {resources.map(({ field, title, description, count }) => (
        <section key={field} className={styles.configCard}>
          <div className={styles.cardHeading}>
            <h3>
              {title}
              {count !== undefined && <span>{count}</span>}
            </h3>
            {canManage && (
              <Button
                type="text"
                size="small"
                icon={<Plus size={16} />}
                aria-label={t("projectWorkbench.configureNamed", {
                  name: title,
                })}
                onClick={() => configure(field)}
                disabled={busy}
              />
            )}
          </div>
          <p
            className={
              field === "system_prompt" ? styles.instructionExcerpt : undefined
            }
          >
            {description}
          </p>
          {field === "system_prompt" && project.system_prompt && (
            <details className={styles.instructions}>
              <summary>{t("projectWorkbench.fullInstructions")}</summary>
              <p>{project.system_prompt}</p>
            </details>
          )}
        </section>
      ))}
      {canManage && (
        <Button
          block
          icon={<Settings size={14} />}
          onClick={() => configure()}
          disabled={busy}
        >
          {t("projectWorkbench.allSettings")}
        </Button>
      )}
      {management}
    </div>
  );
  return (
    <div className={styles.workbench}>
      <header className={styles.header}>
        <nav
          className={styles.breadcrumb}
          aria-label={t("projectWorkbench.breadcrumb")}
        >
          <Link to="/projects">
            <FolderOpen size={18} />
            <span>{t("projects.title")}</span>
          </Link>
          <span aria-hidden>/</span>
          <h1>{project.name}</h1>
        </nav>
        <div className={styles.headerActions}>
          <ProjectMembers
            project={project}
            canManage={canManage}
            openRequest={openMembers}
            onChange={onMembersChanged}
            onAccess={() => configure("access")}
          />
          <Button
            className={styles.compactConfigButton}
            icon={<PanelRightOpen size={16} />}
            aria-label={t("projects.configure")}
            onClick={() => setConfigOpen(true)}
          />
          {collapsed && (
            <Button
              className={styles.restoreConfigButton}
              icon={<PanelRightOpen size={16} />}
              aria-label={t("projectWorkbench.expandConfig")}
              onClick={() => setCollapsed(false)}
            />
          )}
        </div>
      </header>
      <div className={`${styles.layout} ${collapsed ? styles.collapsed : ""}`}>
        <section
          className={styles.main}
          aria-label={t("projectWorkbench.content")}
        >
          <CommentIndex
            key={project.agent_id + project.project_role}
            project={project.agent_id}
            readOnly={readOnly}
            tab={tab}
          >
            <Tabs
              className={styles.tabs}
              activeKey={tab}
              tabBarExtraContent={
                tab === "tasks" && libraryUserId && ready ? (
                  <Button
                    type="text"
                    disabled={creating || reading || busy}
                    icon={<FolderOpen size={15} />}
                    onClick={reference.openPicker}
                  >
                    {t("projects.startWithFiles")}
                  </Button>
                ) : undefined
              }
              onChange={setTab}
              items={[
                {
                  key: "activity",
                  forceRender: true,
                  label: (
                    <Badge dot={unread > 0} offset={[5, 0]}>
                      {t("projectWorkbench.activity")}
                    </Badge>
                  ),
                  children: (
                    <>
                      <ProjectEvents
                        project={project.agent_id}
                        active={tab === "activity"}
                        setUnread={setUnread}
                        openMembers={() => setOpenMembers((n) => n + 1)}
                        openAssets={() => setTab("assets")}
                        openConfig={() =>
                          canManage ? configure() : setConfigOpen(true)
                        }
                      />
                      {tab === "activity" && (
                        <RecentComments start={() => setTab("discussion")} />
                      )}
                      {recentTasks}
                    </>
                  ),
                },
                {
                  key: "discussion",
                  label: t("discussion.tab"),
                  children: tab === "discussion" && (
                    <Discussion
                      key={project.agent_id}
                      project={project.agent_id}
                    />
                  ),
                },
                {
                  key: "plans",
                  label: t("projectWorkbench.plans"),
                  children: (
                    <ProjectPlanning
                      projectId={project.agent_id}
                      view="plans"
                      readOnly={readOnly}
                      onReference={
                        ready && !creating && !reading && libraryUserId
                          ? (plan, assignee) =>
                              attach({
                                kind: "plan",
                                sourceId: project.agent_id + "/" + plan.id,
                                title: plan.title,
                                fields: {
                                  [t("mediaReference.source")]: project.name,
                                  [t("mediaReference.status")]: plan.status,
                                  [t("projectPlanning.dueDate")]:
                                    plan.due_date ?? "—",
                                  [t("projectPlanning.assignee")]:
                                    assignee ?? "—",
                                  [t("mediaReference.content")]:
                                    plan.description,
                                },
                              })
                          : undefined
                      }
                      active={tab === "plans"}
                    />
                  ),
                },
                {
                  key: "tasks",
                  label: t("projectWorkbench.tasks"),
                  children: tasks,
                },
                {
                  key: "assets",
                  label: t("projectWorkbench.assets"),
                  children: (
                    <>
                      {tab === "assets" && (
                        <ProjectLibrary
                          key={project.project_role}
                          projectId={project.agent_id}
                          readOnly={readOnly}
                          onReference={
                            ready && !creating && !reading && !busy
                              ? (item) => void attachFile(item)
                              : undefined
                          }
                        />
                      )}
                      <div className={styles.assetHeading}>
                        <div>
                          <h2>{t("projectWorkbench.projectAssets")}</h2>
                          <p>{t("projectWorkbench.assetsHint")}</p>
                        </div>
                        {canManage && (
                          <Button
                            icon={<FolderOpen size={15} />}
                            onClick={() => setWorkspaceOpen(true)}
                            disabled={!ready}
                          >
                            {t("projectWorkbench.manageFiles")}
                          </Button>
                        )}
                      </div>
                      {libraryUserId && ready && !workspaceOpen && (
                        <LibraryArtifacts
                          projectOnly
                          initialPath={
                            typeof templateId === "string" ? "project" : "."
                          }
                          initialAgentId={project.agent_id}
                          onReference={(item) => void attachFile(item.path)}
                          onImported={(item) =>
                            setNotice({
                              type: "success",
                              text: t("projectWorkbench.saved", {
                                name: item.name,
                              }),
                            })
                          }
                        />
                      )}
                      {typeof templateId === "string" ? (
                        <ProjectGuide
                          projectId={project.agent_id}
                          templateId={templateId}
                          canEdit={canManage && ready}
                          onStart={(prompt) => {
                            if (draft.trim() || reference.card)
                              setDraft((old) =>
                                [old, prompt].filter(Boolean).join("\n"),
                              );
                            else void onNewTask(prompt);
                          }}
                          busy={busy || !ready || creating || reading}
                          embedded
                        />
                      ) : libraryUserId && ready ? null : (
                        <p className={styles.emptyAssets}>
                          {t("projectWorkbench.noTemplate")}
                        </p>
                      )}
                    </>
                  ),
                },
              ]}
            />
          </CommentIndex>
          {readOnly ? (
            <p className={styles.viewer}>
              {t(
                project.archived
                  ? "projects.archiveHint"
                  : "projectMembers.readOnly",
              )}
            </p>
          ) : (
            <form
              className={styles.composer}
              onSubmit={(event) => {
                event.preventDefault();
                void createTask();
              }}
            >
              {notice && (
                <Alert
                  type={notice.type}
                  message={notice.text}
                  closable
                  onClose={() => setNotice(null)}
                />
              )}
              {reference.card}
              <Input.TextArea
                aria-label={t("projectWorkbench.taskPrompt")}
                placeholder={t("projectWorkbench.taskPlaceholder")}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                autoSize={{ minRows: 2, maxRows: 5 }}
                disabled={creating}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    (event.ctrlKey || event.metaKey) &&
                    !isImeComposing(event)
                  ) {
                    event.preventDefault();
                    void createTask();
                  }
                }}
              />
              <div className={styles.composerFooter}>
                {libraryUserId && ready ? (
                  reference.renderPicker(!isMobile)
                ) : (
                  <span>
                    {t(
                      ready
                        ? "projectWorkbench.composerHint"
                        : "projects.stoppedHint",
                    )}
                  </span>
                )}
                <Button
                  type="primary"
                  htmlType="submit"
                  icon={<ArrowUp size={16} />}
                  loading={creating}
                  disabled={
                    busy ||
                    !ready ||
                    reading ||
                    reference.blocked ||
                    Boolean(reference.card && !draft.trim())
                  }
                >
                  {t("projects.newTask")}
                </Button>
              </div>
            </form>
          )}
        </section>
        {!collapsed && (
          <aside
            className={styles.sidebar}
            aria-label={t("projects.configure")}
          >
            <div className={styles.sidebarHeading}>
              <h2>{t("projects.configure")}</h2>
              <Button
                type="text"
                size="small"
                icon={<PanelRightClose size={17} />}
                aria-label={t("projectWorkbench.collapseConfig")}
                onClick={() => setCollapsed(true)}
              />
            </div>
            {configuration}
          </aside>
        )}
      </div>
      <Drawer
        title={t("projects.configure")}
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        width={isMobile ? "100%" : 360}
      >
        {configuration}
      </Drawer>
      {workspaceOpen && (
        <Suspense fallback={<Spin />}>
          <WorkspaceDrawer
            agentId={project.agent_id}
            open
            onClose={() => setWorkspaceOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
