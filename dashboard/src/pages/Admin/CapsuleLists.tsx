import AudienceImports from "./AudienceImports";
import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Drawer,
  Form,
  Input,
  Modal,
  Popconfirm,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import { useTranslation } from "react-i18next";
import {
  listsApi,
  type Audience,
  type ListMember,
} from "../../api/modules/capsuleLists";
import { apiErrorMessage } from "../../utils/apiError";

export default function CapsuleLists({
  lists,
  refresh,
}: {
  lists: Audience[];
  refresh: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Audience | "new">();
  const [name, setName] = useState("");
  const [id, setId] = useState("");
  const list = lists.find((a) => a.whitelist_id === id);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [data, setData] = useState<{ items: ListMember[]; total: number }>({
    items: [],
    total: 0,
  });
  const [member, setMember] = useState<ListMember | "new">();
  const [form] = Form.useForm<Omit<ListMember, "member_id">>();
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!list) return;
    const ctrl = new AbortController();
    setLoading(true);
    void listsApi
      .page(list.whitelist_id, q, page, ctrl.signal)
      .then((rows) => {
        if (ctrl.signal.aborted) return;
        if (!rows.items.length && page > 1) setPage(1);
        setData(rows);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted)
          setError(apiErrorMessage(e, t("chatStarters.loadFailed"), t));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [list, q, page, t]);
  async function mutate(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
      setEditing(undefined);
      setMember(undefined);
      await refresh();
    } catch (e) {
      setError(apiErrorMessage(e, t("chatStarters.saveFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  function openMember(m: ListMember | "new") {
    form.setFieldsValue(
      m === "new"
        ? { mobile: "", name: "", department: "", remark: "" }
        : {
            name: m.name,
            department: m.department,
            remark: m.remark,
            mobile: "",
          },
    );
    setError("");
    setMember(m);
  }
  const warning = error && (
    <Alert type="error" message={error} closable onClose={() => setError("")} />
  );
  const buttons = (a: Audience) => (
    <Space wrap>
      <Button
        onClick={() => {
          setQ("");
          setPage(1);
          setData({ items: [], total: 0 });
          setId(a.whitelist_id);
          setError("");
        }}
      >
        {t("audience.manage")}
      </Button>
      <Button
        type="text"
        onClick={() => {
          setName(a.name);
          setEditing(a);
          setError("");
        }}
      >
        {t("audience.rename")}
      </Button>
      <Popconfirm
        title={t("audience.stateConfirm")}
        onConfirm={() => mutate(() => listsApi.edit(a, a.name, !a.enabled))}
      >
        <Button type="text">
          {t(a.enabled ? "audience.pause" : "audience.enable")}
        </Button>
      </Popconfirm>
      <Popconfirm
        title={t("audience.deleteConfirm", { name: a.name })}
        onConfirm={() => mutate(() => listsApi.remove(a))}
      >
        <Button
          danger
          type="text"
          disabled={!!(a.draft.length || a.published.length)}
        >
          {t("common.delete")}
        </Button>
      </Popconfirm>
    </Space>
  );
  return (
    <>
      <Space wrap>
        <Button
          type="primary"
          onClick={() => {
            setName("");
            setEditing("new");
            setError("");
          }}
        >
          {t("audience.create")}
        </Button>
        <Button onClick={() => void refresh()}>{t("common.refresh")}</Button>
      </Space>
      <Typography.Paragraph type="secondary">
        {t("audience.live")}
      </Typography.Paragraph>
      {!editing && !member && !id && warning}
      <Table
        size="middle"
        rowKey="whitelist_id"
        dataSource={lists}
        scroll={{ x: 780 }}
        pagination={{ hideOnSinglePage: true }}
        columns={[
          {
            title: t("audience.name"),
            render: (_, a) => (
              <Space wrap>
                <strong>{a.name}</strong>
                <Tag color={a.enabled ? "green" : "default"}>
                  {t(a.enabled ? "audience.enabled" : "audience.paused")}
                </Tag>
              </Space>
            ),
          },
          { title: t("audience.count"), dataIndex: "total" },
          {
            title: t("audience.bound"),
            render: (_, a) => (
              <>
                {a.published.join("、") || "—"}
                {a.draft.join() !== a.published.join() && (
                  <div>
                    {t("chatStarters.draft")} · {a.draft.join("、") || "—"}
                  </div>
                )}
              </>
            ),
          },
          { title: t("audience.actions"), render: (_, a) => buttons(a) },
        ]}
      />
      <Modal
        open={!!editing}
        title={t(editing === "new" ? "audience.create" : "audience.rename")}
        onCancel={() => setEditing(undefined)}
        okText={t("common.save")}
        confirmLoading={busy}
        okButtonProps={{ disabled: !name.trim() }}
        onOk={() =>
          editing &&
          mutate(() =>
            editing === "new"
              ? listsApi.create(name.trim())
              : listsApi.edit(editing, name.trim(), editing.enabled),
          )
        }
      >
        {warning}
        <Input
          aria-label={t("audience.name")}
          placeholder={t("audience.name")}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Modal>
      <Drawer
        width={900}
        title={list?.name}
        open={!!list}
        destroyOnClose
        onClose={() => {
          setId("");
          setError("");
        }}
      >
        {list && (
          <>
            {!member && warning}
            <AudienceImports key={id} list={list} refresh={refresh} />
            <Space wrap>
              <Input.Search
                allowClear
                placeholder={t("audience.search")}
                onSearch={(s) => {
                  setPage(1);
                  setQ(s);
                }}
              />
              <Button type="primary" onClick={() => openMember("new")}>
                {t("audience.add")}
              </Button>
              <Button onClick={() => void refresh()}>
                {t("common.refresh")}
              </Button>
            </Space>
            <Table
              rowKey="member_id"
              size="small"
              loading={loading}
              scroll={{ x: 620 }}
              dataSource={data.items}
              pagination={{
                current: page,
                total: data.total,
                pageSize: 30,
                showSizeChanger: false,
                onChange: setPage,
              }}
              columns={[
                ...(["mobile", "name", "department", "remark"] as const).map(
                  (k) => ({
                    title: t("audience." + (k === "name" ? "person" : k)),
                    dataIndex: k,
                    ellipsis: true,
                  }),
                ),
                {
                  title: t("audience.actions"),
                  width: 160,
                  render: (_, m) => (
                    <Space>
                      <Button type="link" onClick={() => openMember(m)}>
                        {t("common.edit")}
                      </Button>
                      <Popconfirm
                        title={t("audience.removeConfirm")}
                        onConfirm={() =>
                          mutate(() => listsApi.member(list, m.member_id))
                        }
                      >
                        <Button danger type="text">
                          {t("common.delete")}
                        </Button>
                      </Popconfirm>
                    </Space>
                  ),
                },
              ]}
            />
            <Modal
              title={t(member === "new" ? "audience.add" : "common.edit")}
              open={!!member}
              confirmLoading={busy}
              onCancel={() => setMember(undefined)}
              onOk={() => form.submit()}
              okText={t("common.save")}
            >
              {warning}
              <Form
                form={form}
                layout="vertical"
                onFinish={(values) =>
                  mutate(() =>
                    listsApi.member(
                      list,
                      member && member !== "new" ? member.member_id : undefined,
                      values,
                    ),
                  )
                }
              >
                <Form.Item
                  name="mobile"
                  label={t("audience.mobile")}
                  rules={[{ required: member === "new" }]}
                >
                  <Input
                    maxLength={32}
                    placeholder={
                      member && member !== "new"
                        ? member.mobile + " · " + t("audience.keep")
                        : ""
                    }
                  />
                </Form.Item>
                <Form.Item name="name" label={t("audience.person")}>
                  <Input maxLength={80} />
                </Form.Item>
                <Form.Item name="department" label={t("audience.department")}>
                  <Input maxLength={120} />
                </Form.Item>
                <Form.Item name="remark" label={t("audience.remark")}>
                  <Input maxLength={300} />
                </Form.Item>
              </Form>
            </Modal>
          </>
        )}
      </Drawer>
    </>
  );
}
