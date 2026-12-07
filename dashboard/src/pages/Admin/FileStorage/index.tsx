import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Drawer,
  Form,
  Input,
  Modal,
  Popconfirm,
  Progress,
  Select,
  Space,
  Switch,
  Table,
} from "antd";
import { HardDrive } from "lucide-react";
import { useTranslation } from "react-i18next";
import PageShell from "../../../layouts/PageShell";
import FilePreview from "../../../components/FilePreview";
import FileUploadButton from "../../../components/FileUploadButton";
import {
  fileStorageApi,
  type StorageProfile,
  type StorageProfileInput,
  type StoredFile,
} from "../../../api/modules/fileStorage";
import { apiErrorMessage } from "../../../utils/apiError";
import { saveBlobAsFile } from "../../../utils/saveBlobAsFile";
import { formatServerDateTime } from "../../../utils/formatMessageTime";
import { useServerTimezone } from "../../../hooks/useServerTimezone";
import {
  OctopCard,
  OctopCardGrid,
  OctopCardHeader,
  OctopCardIcon,
  OctopCardTitleBlock,
  OctopCardNameRow,
  OctopCardName,
  OctopCardState,
  OctopCardId,
  OctopCardDesc,
  OctopCardFooter,
  OctopCardFooterRight,
} from "../../../components/OctopCard";
import styles from "./index.module.less";

const initial: StorageProfileInput = {
  name: "",
  mode: "local",
  endpoint: "",
  bucket: "",
  region: "",
  prefix: "octop",
  path_style: false,
};

export default function FileStoragePage({
  view,
}: {
  view: "configs" | "files";
}) {
  const { t } = useTranslation();
  const timezone = useServerTimezone();
  const [profiles, setProfiles] = useState<StorageProfile[]>([]);
  const [active, setActive] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const actionLock = useRef(false);
  const [open, setOpen] = useState(false);
  const [configsOpen, setConfigsOpen] = useState(false);
  const [preview, setPreview] = useState<StoredFile>();
  const fetchPreview = useCallback(
    (
      progress?: (loaded: number, total: number) => void,
      signal?: AbortSignal,
    ) => fileStorageApi.download(preview!.id, signal, progress),
    [preview],
  );
  const [credentialId, setCredentialId] = useState<string>();
  const [form] = Form.useForm<StorageProfileInput>();
  const mode = Form.useWatch("mode", form) ?? "local";
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<string>();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [progress, setProgress] = useState<number>();
  const loadProfiles = useCallback(async () => {
    const result = await fileStorageApi.configs();
    setProfiles(result.items);
    setActive(result.active_id);
  }, []);
  useEffect(() => {
    void loadProfiles().catch((e) =>
      setError(apiErrorMessage(e, t("fileStorage.failed"), t)),
    );
  }, [loadProfiles, t]);
  useEffect(() => {
    if (view !== "files") return;
    const controller = new AbortController();
    setLoading(true);
    void fileStorageApi
      .files(search, filter, page, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setFiles(result.items);
          setTotal(result.total);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(apiErrorMessage(e, t("fileStorage.failed"), t));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [view, search, filter, page, revision, t]);
  const perform = async (fn: () => Promise<unknown>, success: string) => {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(success);
      await loadProfiles();
      setRevision((v) => v + 1);
    } catch (e) {
      setError(apiErrorMessage(e, t("fileStorage.failed"), t));
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  };
  const save = (values: StorageProfileInput) =>
    void perform(
      async () => {
        if (credentialId)
          await fileStorageApi.credentials(credentialId, {
            access_key: values.access_key || "",
            secret_key: values.secret_key || "",
            session_token: values.session_token || "",
          });
        else await fileStorageApi.create(values);
        setOpen(false);
        form.resetFields();
      },
      t(
        credentialId ? "fileStorage.credentialsUpdated" : "fileStorage.created",
      ),
    );
  const download = (file: StoredFile) =>
    perform(async () => {
      await saveBlobAsFile(await fileStorageApi.download(file.id), file.name);
    }, "");
  const upload = (file?: File) => {
    if (!file) return;
    return perform(async () => {
      setProgress(0);
      try {
        await fileStorageApi.upload(file, setProgress);
        setPage(1);
      } finally {
        setProgress(undefined);
      }
    }, t("fileStorage.uploaded"));
  };
  return (
    <PageShell
      embedded={view === "configs"}
      title={t(
        view === "configs"
          ? "fileStorage.configTitle"
          : "fileStorage.filesTitle",
      )}
      subtitle={t(
        view === "configs" ? "fileStorage.configHint" : "fileStorage.filesHint",
      )}
    >
      {error && (
        <Alert
          className={styles.notice}
          type="error"
          showIcon
          message={error}
          role="alert"
        />
      )}
      {notice && (
        <Alert
          className={styles.notice}
          type="success"
          message={notice}
          role="status"
        />
      )}
      <div className={styles.toolbar}>
        {view === "configs" ? (
          <Space wrap>
            <Button
              type="primary"
              onClick={() => {
                setCredentialId(undefined);
                form.resetFields();
                form.setFieldsValue(initial);
                setOpen(true);
              }}
            >
              {t("fileStorage.add")}
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                void perform(
                  () => fileStorageApi.environment(),
                  t("fileStorage.switched"),
                )
              }
            >
              {t("fileStorage.useEnvironment")}
            </Button>
          </Space>
        ) : (
          <Space wrap>
            <Input.Search
              aria-label={t("fileStorage.search")}
              placeholder={t("fileStorage.search")}
              value={query}
              allowClear
              onChange={(e) => setQuery(e.target.value)}
              onSearch={(value) => {
                setSearch(value.trim());
                setPage(1);
              }}
            />
            <Select
              aria-label={t("fileStorage.filter")}
              placeholder={t("fileStorage.filter")}
              allowClear
              value={filter}
              onChange={(value) => {
                setFilter(value);
                setPage(1);
              }}
              className={styles.filter}
              options={profiles.map((p) => ({ value: p.id, label: p.name }))}
            />
            <FileUploadButton
              type="primary"
              disabled={busy}
              label={t("fileStorage.upload")}
              onSelect={async ([file]) => {
                await upload(file);
              }}
            />
            <Button onClick={() => setConfigsOpen(true)}>
              {t("fileStorage.configTitle")}
            </Button>
          </Space>
        )}
        <Button
          disabled={busy}
          onClick={() => void perform(async () => {}, "")}
        >
          {t("fileStorage.refresh")}
        </Button>
      </div>
      {progress !== undefined && <Progress percent={progress} />}
      {view === "configs" ? (
        <OctopCardGrid>
          {profiles.map((profile) => (
            <OctopCard key={profile.id}>
              <OctopCardHeader>
                <OctopCardIcon>
                  <HardDrive size={22} />
                </OctopCardIcon>
                <OctopCardTitleBlock>
                  <OctopCardNameRow>
                    <OctopCardName>{profile.name}</OctopCardName>
                    {active === profile.id && (
                      <OctopCardState>{t("fileStorage.active")}</OctopCardState>
                    )}
                  </OctopCardNameRow>
                  <OctopCardId value={profile.id} />
                </OctopCardTitleBlock>
              </OctopCardHeader>
              <OctopCardDesc compact>
                {profile.mode.toUpperCase()} ·{" "}
                {profile.mode === "local"
                  ? t("fileStorage.localDirectory")
                  : `${profile.bucket} · ${profile.endpoint || profile.region}`}
              </OctopCardDesc>
              <OctopCardFooter>
                <OctopCardFooterRight>
                  {profile.mode !== "local" && (
                    <Button
                      size="small"
                      disabled={busy}
                      onClick={() => {
                        form.resetFields();
                        form.setFieldsValue(profile);
                        setCredentialId(profile.id);
                        setOpen(true);
                      }}
                    >
                      {t("fileStorage.credentials")}
                    </Button>
                  )}
                  <Button
                    size="small"
                    disabled={busy}
                    onClick={() =>
                      void perform(
                        () => fileStorageApi.probe(profile.id),
                        t("fileStorage.probePassed"),
                      )
                    }
                  >
                    {t("fileStorage.probe")}
                  </Button>
                  <Button
                    size="small"
                    disabled={busy || active === profile.id}
                    onClick={() =>
                      void perform(
                        () => fileStorageApi.activate(profile.id),
                        t("fileStorage.switched"),
                      )
                    }
                  >
                    {t("fileStorage.activate")}
                  </Button>
                  <Popconfirm
                    title={t("fileStorage.deleteConfirm")}
                    onConfirm={() =>
                      perform(
                        () => fileStorageApi.remove(profile.id),
                        t("fileStorage.deleted"),
                      )
                    }
                  >
                    <Button
                      danger
                      size="small"
                      disabled={busy || active === profile.id}
                    >
                      {t("fileStorage.delete")}
                    </Button>
                  </Popconfirm>
                </OctopCardFooterRight>
              </OctopCardFooter>
            </OctopCard>
          ))}
        </OctopCardGrid>
      ) : (
        <Table<StoredFile>
          rowKey="id"
          dataSource={files}
          loading={loading}
          scroll={{ x: 900 }}
          pagination={{
            current: page,
            pageSize: 50,
            total,
            showSizeChanger: false,
            onChange: setPage,
          }}
          columns={[
            { title: t("fileStorage.name"), dataIndex: "name", ellipsis: true },
            {
              title: t("fileStorage.profile"),
              dataIndex: "config_id",
              render: (id: string) =>
                profiles.find((p) => p.id === id)?.name || id,
            },
            {
              title: t("fileStorage.owner"),
              dataIndex: "owner_user_id",
              width: 90,
            },
            {
              title: t("fileStorage.source"),
              dataIndex: "source",
              ellipsis: true,
            },
            {
              title: t("fileStorage.size"),
              dataIndex: "size_bytes",
              width: 110,
              render: (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`,
            },
            {
              title: t("fileStorage.createdAt"),
              dataIndex: "created_at",
              width: 180,
              render: (value: number) => formatServerDateTime(value, timezone),
            },
            {
              title: t("fileStorage.actions"),
              key: "actions",
              width: 160,
              render: (_, file) => (
                <Space>
                  <Button size="small" onClick={() => setPreview(file)}>
                    {t("fileStorage.preview")}
                  </Button>
                  <Button
                    size="small"
                    disabled={busy}
                    onClick={() => void download(file)}
                  >
                    {t("fileStorage.download")}
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      )}
      {view === "files" && (
        <Drawer
          title={t("fileStorage.configTitle")}
          open={configsOpen}
          width="min(960px, 100vw)"
          destroyOnHidden
          onClose={() => {
            setConfigsOpen(false);
            void perform(async () => {}, "");
          }}
        >
          <FileStoragePage view="configs" />
        </Drawer>
      )}
      <Modal
        title={preview?.name}
        open={!!preview}
        onCancel={() => setPreview(undefined)}
        width="min(1000px, calc(100vw - 32px))"
        destroyOnHidden
        footer={
          <Button
            onClick={() => preview && void download(preview)}
            disabled={busy}
          >
            {t("fileStorage.download")}
          </Button>
        }
      >
        {preview && (
          <FilePreview
            key={preview.id}
            item={preview}
            fetchBlob={fetchPreview}
            onDownload={() => download(preview)}
          />
        )}
      </Modal>
      <Modal
        open={open}
        title={t(credentialId ? "fileStorage.credentials" : "fileStorage.add")}
        onCancel={() => {
          if (!busy) setOpen(false);
        }}
        footer={null}
        maskClosable={!busy}
        closable={!busy}
        keyboard={!busy}
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={initial}
          onFinish={save}
          validateTrigger="onBlur"
          scrollToFirstError
        >
          <Form.Item
            name="name"
            label={t("fileStorage.name")}
            rules={[
              {
                required: true,
                whitespace: true,
                message: t("fileStorage.required"),
              },
            ]}
          >
            <Input disabled={!!credentialId} maxLength={100} />
          </Form.Item>
          <Form.Item name="mode" label={t("fileStorage.mode")}>
            <Select
              disabled={!!credentialId}
              onChange={(value) =>
                form.setFieldValue("path_style", value === "minio")
              }
              options={[
                { value: "local", label: "Local" },
                { value: "minio", label: "MinIO" },
                { value: "cos", label: t("fileStorage.tencent") },
                { value: "oss", label: t("fileStorage.aliyun") },
                { value: "s3", label: "S3" },
              ]}
            />
          </Form.Item>
          {mode !== "local" && (
            <>
              <Form.Item
                name="endpoint"
                label="Endpoint"
                extra={t("fileStorage.endpointHint")}
                rules={[
                  { type: "url", message: t("fileStorage.urlInvalid") },
                  {
                    required: mode !== "s3",
                    message: t("fileStorage.required"),
                  },
                ]}
              >
                <Input
                  disabled={!!credentialId}
                  placeholder="https://s3.example.com"
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </Form.Item>
              <Form.Item
                name="bucket"
                label="Bucket"
                rules={[{ required: true, message: t("fileStorage.required") }]}
              >
                <Input
                  disabled={!!credentialId}
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </Form.Item>
              <Form.Item name="region" label="Region">
                <Input
                  disabled={!!credentialId}
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </Form.Item>
              <Form.Item
                name="access_key"
                label="Access Key"
                rules={[{ required: true, message: t("fileStorage.required") }]}
              >
                <Input autoCapitalize="none" spellCheck={false} />
              </Form.Item>
              <Form.Item
                name="secret_key"
                label="Secret Key"
                rules={[{ required: true, message: t("fileStorage.required") }]}
              >
                <Input.Password autoComplete="new-password" />
              </Form.Item>
              <Form.Item
                name="session_token"
                label={t("fileStorage.sessionToken")}
              >
                <Input.Password autoComplete="new-password" />
              </Form.Item>
              <Form.Item
                name="path_style"
                label={t("fileStorage.pathStyle")}
                valuePropName="checked"
              >
                <Switch disabled={!!credentialId} />
              </Form.Item>
            </>
          )}
          <Form.Item name="prefix" label={t("fileStorage.prefix")}>
            <Input
              disabled={!!credentialId}
              autoCapitalize="none"
              spellCheck={false}
            />
          </Form.Item>
          <p>{t("fileStorage.immutableHint")}</p>
          <Button type="primary" htmlType="submit" loading={busy}>
            {t("fileStorage.save")}
          </Button>
        </Form>
      </Modal>
    </PageShell>
  );
}
