import { useEffect, useState, useRef } from "react";
import {
  Alert,
  Avatar,
  Button,
  Modal,
  Popconfirm,
  Select,
  Spin,
  Tag,
} from "antd";
import { Users, UserPlus, Ellipsis } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  projectsApi,
  type ProjectRole,
  type ProjectMember,
} from "../../api/modules/projects";
import type { OctopAgent } from "../../context/AgentContext";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { apiErrorMessage } from "../../utils/apiError";
import InviteAccount from "../../components/InviteAccount";
import ProjectApplications from "./ProjectApplications";
import InvitationLinks from "./InvitationLinks";
import styles from "./ProjectMembers.module.less";

export default function ProjectMembers({
  project,
  canManage,
  onChange,
  onAccess,
  openRequest,
}: {
  project: OctopAgent;
  canManage: boolean;
  onChange?: () => void;
  onAccess: () => void;
  openRequest?: number;
}) {
  const { t } = useTranslation();
  const translate = useRef(t);
  translate.current = t;
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (openRequest) {
      setName("");
      setRole("viewer");
      setOpen(true);
    }
  }, [openRequest]);
  const [rows, setRows] = useState<ProjectMember[]>([]);
  const [name, setName] = useState("");
  const [role, setRole] = useState<ProjectRole>("viewer");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [rev, reload] = useState(0);
  const manage =
    !project.archived && (canManage || project.project_role === "admin");
  const id = project.agent_id;
  const roles: ProjectRole[] = canManage
    ? ["viewer", "editor", "admin"]
    : ["viewer", "editor"];
  const options = roles.map((value) => ({
    value,
    label: t("projectMembers." + value),
  }));
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    setLoading(true);
    setRows([]);
    setError("");
    void projectsApi
      .members(id, ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) setRows(data);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted)
          setError(
            apiErrorMessage(
              e,
              translate.current("projects.loadFailed"),
              translate.current,
            ),
          );
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [id, open, rev]);
  async function change(username: string, next?: ProjectRole) {
    if (!username || busy) return;
    setBusy(true);
    setError("");
    try {
      if (next) await projectsApi.invite(id, username, next);
      else await projectsApi.removeMember(id, username);
      onChange?.();
      if (!next && username === user?.username) {
        navigate("/projects");
        return;
      }
      setName("");
      reload((x) => x + 1);
    } catch (e) {
      setError(apiErrorMessage(e, t("projects.operationFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        icon={<Users size={16} />}
        onClick={() => {
          setName("");
          setRole("viewer");
          setOpen(true);
        }}
      >
        {t(manage ? "projectMembers.invite" : "projectMembers.title")}
      </Button>
      <Modal
        title={t("projectMembers.title") + " · " + project.name}
        open={open}
        onCancel={() => {
          if (!busy) setOpen(false);
        }}
        footer={null}
        width={530}
      >
        {manage && open && (
          <ProjectApplications
            id={id}
            onApproved={() => {
              reload((x) => x + 1);
              onChange?.();
            }}
          />
        )}
        {manage && (
          <form
            className={styles.invite}
            onSubmit={(e) => {
              e.preventDefault();
              if (!loading && name) void change(name, role);
            }}
          >
            {open && (
              <InviteAccount
                label={t("projectMembers.account")}
                scope={id}
                load={projectsApi.candidates}
                excluded={rows.map((m) => m.username)}
                value={name}
                disabled={busy || loading}
                onChange={setName}
              />
            )}
            <Select
              aria-label={t("projectMembers.role")}
              value={role}
              options={options}
              disabled={busy}
              onChange={setRole}
            />
            <Button
              type="primary"
              icon={<UserPlus size={15} />}
              htmlType="submit"
              loading={busy}
              disabled={!name.trim() || loading}
            >
              {t("projectMembers.add")}
            </Button>
          </form>
        )}
        {manage && <InvitationLinks key={id} id={id} />}
        <p className={styles.hint}>{t("projectMembers.hint")}</p>
        {project.visibility !== "owner" && project.visibility && (
          <Alert type="info" message={t("projectMembers.inherited")} />
        )}
        {error && (
          <Alert
            type="error"
            message={error}
            action={
              <Button size="small" onClick={() => reload((x) => x + 1)}>
                {t("common.retry")}
              </Button>
            }
          />
        )}
        {loading ? (
          <Spin />
        ) : (
          <ul className={styles.list}>
            {rows.map((row) => {
              const self = row.user_id === user?.id;
              const editable =
                manage &&
                !self &&
                row.role !== "owner" &&
                (canManage || row.role !== "admin");
              return (
                <li key={row.user_id}>
                  <Avatar>
                    {(row.display_name || row.username).slice(0, 1)}
                  </Avatar>
                  <div className={styles.identity}>
                    <strong>{row.display_name || row.username}</strong>
                    {row.display_name && <small>{row.username}</small>}
                  </div>
                  {editable ? (
                    <Select
                      variant="borderless"
                      aria-label={row.username + " " + t("projectMembers.role")}
                      value={row.role as ProjectRole}
                      options={options}
                      disabled={busy}
                      onChange={(value) => void change(row.username, value)}
                    />
                  ) : (
                    <Tag>{t("projectMembers." + row.role)}</Tag>
                  )}
                  {(editable ||
                    (!project.archived && self && row.role !== "owner")) && (
                    <Popconfirm
                      title={t(
                        self
                          ? "projectMembers.leaveConfirm"
                          : "projectMembers.removeConfirm",
                        { name: row.username },
                      )}
                      onConfirm={() => change(row.username)}
                      okText={t(
                        self ? "projectMembers.leave" : "projectMembers.remove",
                      )}
                      cancelText={t("common.cancel")}
                      okButtonProps={{ danger: true }}
                    >
                      <Button
                        type="text"
                        disabled={busy}
                        aria-label={
                          t(
                            self
                              ? "projectMembers.leave"
                              : "projectMembers.remove",
                          ) +
                          " " +
                          row.username
                        }
                        icon={<Ellipsis size={16} />}
                      />
                    </Popconfirm>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div className={styles.footer}>
          {canManage && (
            <Button
              type="link"
              onClick={() => {
                setOpen(false);
                onAccess();
              }}
            >
              {t("projects.access")}
            </Button>
          )}
        </div>
      </Modal>
    </>
  );
}
