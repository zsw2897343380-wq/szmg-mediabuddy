import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Dropdown,
  Empty,
  Form,
  Input,
  Modal,
  Pagination,
  Select,
  Spin,
  Tabs,
  Tag,
} from "antd";
import { Ellipsis, Plus, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  projectPlansApi,
  type PlanStatus,
  type ProjectActivity,
  type ProjectPage,
  type ProjectPlan,
  type ProjectPlanContent,
} from "../../api/modules/projectPlans";
import { projectsApi, type ProjectMember } from "../../api/modules/projects";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { apiErrorMessage } from "../../utils/apiError";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import { MessageSquare } from "lucide-react";
import { CommentCount, PreviewLine } from "./CommentIndex";
import { useComments } from "./useComments";
import Discussion from "./Discussion";
import styles from "./ProjectPlanning.module.less";

const statuses: PlanStatus[] = ["todo", "in_progress", "done"];
const statusColors = {
  todo: "default",
  in_progress: "processing",
  done: "success",
};

export default function ProjectPlanning({
  projectId,
  view,
  active = true,
  readOnly = false,
  onReference,
}: {
  projectId: string;
  view?: "plans" | "activity";
  active?: boolean;
  readOnly?: boolean;
  onReference?: (plan: ProjectPlan, assignee?: string) => void;
}) {
  const { t } = useTranslation();
  const { rows: previews } = useComments();
  const [discussion, setDiscussion] = useState<ProjectPlan>();
  const timeZone = useServerTimezone();
  const [localTab, setTab] = useState("plans");
  const tab = view ?? localTab;
  const [status, setStatus] = useState<PlanStatus | "">("");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [plans, setPlans] = useState<ProjectPage<ProjectPlan>>({
    items: [],
    total: 0,
  });
  const [activities, setActivities] = useState<ProjectPage<ProjectActivity>>({
    items: [],
    total: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<ProjectPlan | "new" | null>(null);
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  const mutation = useRef(false);
  const [form] = Form.useForm<ProjectPlanContent>();
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const assignees = members
    .filter((m) => m.role !== "viewer")
    .map((m) => ({
      value: m.user_id,
      label: m.display_name
        ? m.display_name + " (@" + m.username + ")"
        : m.username,
    }));
  useEffect(() => {
    if (!active || tab !== "plans") return;
    const ctrl = new AbortController();
    setMembers([]);
    void projectsApi
      .members(projectId, ctrl.signal)
      .then((rows) => {
        if (!ctrl.signal.aborted) setMembers(rows);
      })
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted)
          setError(apiErrorMessage(err, t("projects.loadFailed"), t));
      });
    return () => ctrl.abort();
  }, [projectId, active, tab, revision, t]);
  const refresh = () => setRevision((value) => value + 1);
  const statusOptions = statuses.map((value) => ({
    value,
    label: t(`projectPlanning.status.${value}`),
  }));

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const load =
      tab === "plans"
        ? projectPlansApi
            .list(projectId, status, page, controller.signal)
            .then((result) => {
              if (!controller.signal.aborted) setPlans(result);
            })
        : projectPlansApi
            .activities(projectId, page, controller.signal)
            .then((result) => {
              if (!controller.signal.aborted) setActivities(result);
            });
    void load
      .catch((err) => {
        if (!controller.signal.aborted)
          setError(apiErrorMessage(err, t("projects.loadFailed"), t));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [projectId, tab, status, page, revision, t, active]);

  function edit(plan: ProjectPlan | "new") {
    setSaveError("");
    form.setFieldsValue(
      plan === "new"
        ? {
            title: "",
            description: "",
            status: "todo",
            due_date: "",
            assignee_id: null,
          }
        : { ...plan, due_date: plan.due_date ?? "" },
    );
    setEditor(plan);
  }

  async function save(values: ProjectPlanContent) {
    if (!editor || mutation.current) return;
    mutation.current = true;
    setBusy(true);
    setSaveError("");
    const content = {
      ...values,
      title: values.title.trim(),
      due_date: values.due_date || null,
      assignee_id: values.assignee_id ?? null,
    };
    try {
      if (editor === "new") {
        await projectPlansApi.create(projectId, content);
        setStatus("");
        setPage(1);
      } else await projectPlansApi.update(projectId, editor, content);
      setEditor(null);
      refresh();
    } catch (err) {
      setSaveError(apiErrorMessage(err, t("projects.operationFailed"), t));
    } finally {
      mutation.current = false;
      setBusy(false);
    }
  }

  async function remove(plan: ProjectPlan) {
    if (mutation.current) return;
    mutation.current = true;
    setBusy(true);
    try {
      await projectPlansApi.remove(projectId, plan);
      if (plans.items.length === 1 && page > 1) setPage(page - 1);
      else refresh();
    } catch (err) {
      setError(apiErrorMessage(err, t("projects.operationFailed"), t));
    } finally {
      mutation.current = false;
      setBusy(false);
    }
  }

  const total = tab === "plans" ? plans.total : activities.total;
  return (
    <section
      className={view ? styles.embedded : styles.section}
      aria-label={t(
        tab === "activity"
          ? "projectPlanning.activity"
          : "projectPlanning.title",
      )}
    >
      {!view && <h2>{t("projectPlanning.title")}</h2>}
      <p className={styles.hint}>{t("projectPlanning.sharedHint")}</p>
      {tab === "plans" && onReference && !readOnly && (
        <p className={styles.hint}>{t("projectPlanning.aiHint")}</p>
      )}
      {!view && (
        <Tabs
          activeKey={tab}
          onChange={(key) => {
            setTab(key);
            setPage(1);
          }}
          items={[
            { key: "plans", label: t("projectPlanning.plans") },
            { key: "activity", label: t("projectPlanning.activity") },
          ]}
        />
      )}
      <div className={styles.toolbar}>
        {tab === "plans" && (
          <Select<PlanStatus | "">
            aria-label={t("projectPlanning.filterStatus")}
            className={styles.statusFilter}
            value={status}
            options={[
              { value: "", label: t("projectPlanning.allStatuses") },
              ...statusOptions,
            ]}
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
          />
        )}
        <div className={styles.actions}>
          <Button
            icon={<RefreshCw size={14} />}
            onClick={refresh}
            loading={loading}
          >
            {t("common.refresh")}
          </Button>
          {tab === "plans" && !readOnly && (
            <Button
              type="primary"
              icon={<Plus size={14} />}
              onClick={() => edit("new")}
              disabled={busy}
            >
              {t("projectPlanning.create")}
            </Button>
          )}
        </div>
      </div>
      {error && (
        <Alert
          type="error"
          showIcon
          message={error}
          action={<Button onClick={refresh}>{t("common.retry")}</Button>}
        />
      )}
      {loading ? (
        <Spin />
      ) : (
        !error &&
        (tab === "plans" ? (
          plans.items.length ? (
            <ul className={styles.items}>
              {plans.items.map((plan) => (
                <li key={plan.id} className={styles.item}>
                  <div className={styles.body}>
                    <div className={styles.heading}>
                      <h3>{plan.title}</h3>
                      <Tag color={statusColors[plan.status]}>
                        {t(`projectPlanning.status.${plan.status}`)}
                      </Tag>
                      <div className={styles.actions}>
                        <Button
                          size="small"
                          type={discussion?.id === plan.id ? "primary" : "text"}
                          icon={<MessageSquare size={15} />}
                          aria-label={t("discussion.plan")}
                          aria-expanded={discussion?.id === plan.id}
                          onClick={() =>
                            setDiscussion(
                              discussion?.id === plan.id ? undefined : plan,
                            )
                          }
                        >
                          {previews.some((c) => c.plan_id === plan.id) ? (
                            <CommentCount plan={plan.id} />
                          ) : (
                            t("discussion.comment")
                          )}
                        </Button>
                        {onReference && (
                          <Button
                            size="small"
                            type="text"
                            onClick={() =>
                              onReference(
                                plan,
                                assignees.find(
                                  (m) => m.value === plan.assignee_id,
                                )?.label,
                              )
                            }
                          >
                            {t("library.addToChat")}
                          </Button>
                        )}
                        {plan.can_edit && (
                          <>
                            <Button
                              size="small"
                              disabled={busy}
                              onClick={() => edit(plan)}
                            >
                              {t("common.edit")}
                            </Button>

                            <Dropdown
                              trigger={["click"]}
                              menu={{
                                items: [
                                  {
                                    key: "delete",
                                    danger: true,
                                    label: t("common.delete"),
                                    onClick: () =>
                                      Modal.confirm({
                                        title: t(
                                          "projectPlanning.deleteConfirm",
                                        ),
                                        okText: t("common.delete"),
                                        cancelText: t("common.cancel"),
                                        okButtonProps: { danger: true },
                                        onOk: () => remove(plan),
                                      }),
                                  },
                                ],
                              }}
                            >
                              <Button
                                size="small"
                                type="text"
                                disabled={busy}
                                aria-label={t("discussion.options")}
                                icon={<Ellipsis size={16} />}
                              />
                            </Dropdown>
                          </>
                        )}
                      </div>
                    </div>
                    {plan.description && (
                      <p className={styles.description}>{plan.description}</p>
                    )}
                    <div className={styles.meta}>
                      {plan.assignee_id && (
                        <span>
                          {t("projectPlanning.assignee")} ·{" "}
                          {assignees.find((m) => m.value === plan.assignee_id)
                            ?.label ?? t("projectPlanning.former")}
                        </span>
                      )}
                      <span>
                        {t("projectPlanning.creator", {
                          name: plan.creator_name,
                        })}
                      </span>
                      {plan.due_date && (
                        <span>
                          {t("projectPlanning.due", { date: plan.due_date })}
                        </span>
                      )}
                    </div>
                    {discussion?.id === plan.id ? (
                      <Discussion
                        project={projectId}
                        kind="plan"
                        target={plan.id}
                      />
                    ) : (
                      previews
                        .filter((c) => c.plan_id === plan.id)
                        .slice(0, 1)
                        .map((c) => (
                          <PreviewLine key={c.comment_id} row={c} compact />
                        ))
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty description={t("projectPlanning.empty")} />
          )
        ) : activities.items.length ? (
          <ul className={styles.items}>
            {activities.items.map((item) => (
              <li key={item.id} className={styles.activityItem}>
                <span className={styles.avatar} aria-hidden>
                  {item.actor_name.slice(0, 1).toUpperCase()}
                </span>
                <div className={styles.body}>
                  <p className={styles.eventText}>
                    {t(`projectPlanning.events.${item.action}`, {
                      name: item.actor_name,
                      title: item.title,
                    })}
                  </p>
                  <div className={styles.meta}>
                    <Tag color={statusColors[item.status]}>
                      {t(`projectPlanning.status.${item.status}`)}
                    </Tag>
                    <time
                      dateTime={new Date(item.created_at * 1000).toISOString()}
                    >
                      {formatServerDateTime(item.created_at, timeZone)}
                    </time>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Empty description={t("projectPlanning.noActivity")} />
        ))
      )}
      {!loading && !error && total > 30 && (
        <Pagination
          current={page}
          pageSize={30}
          total={total}
          showSizeChanger={false}
          onChange={setPage}
        />
      )}
      <Modal
        open={editor !== null}
        title={t(
          editor === "new" ? "projectPlanning.create" : "projectPlanning.edit",
        )}
        onCancel={() => {
          if (!busy) setEditor(null);
        }}
        onOk={() => form.submit()}
        okText={t("common.save")}
        cancelText={t("common.cancel")}
        confirmLoading={busy}
        cancelButtonProps={{ disabled: busy }}
        closable={!busy}
        maskClosable={!busy}
        keyboard={!busy}
      >
        {saveError && (
          <Alert
            type="error"
            message={saveError}
            description={t("projectPlanning.saveHint")}
          />
        )}
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) => void save(values)}
          disabled={busy}
        >
          <Form.Item
            name="title"
            label={t("projectPlanning.itemTitle")}
            rules={[
              {
                required: true,
                whitespace: true,
                message: t("projects.nameRequired"),
              },
            ]}
          >
            <Input maxLength={200} />
          </Form.Item>
          <Form.Item
            name="description"
            label={t("projectPlanning.description")}
          >
            <Input.TextArea
              autoSize={{ minRows: 3, maxRows: 10 }}
              maxLength={10000}
            />
          </Form.Item>
          <Form.Item name="assignee_id" label={t("projectPlanning.assignee")}>
            <Select
              showSearch
              allowClear
              optionFilterProp="label"
              placeholder={t("projectPlanning.unassigned")}
              options={assignees}
            />
          </Form.Item>
          <Form.Item name="status" label={t("projectPlanning.itemStatus")}>
            <Select options={statusOptions} />
          </Form.Item>
          <Form.Item name="due_date" label={t("projectPlanning.dueDate")}>
            <Input type="date" />
          </Form.Item>
        </Form>
      </Modal>
    </section>
  );
}
