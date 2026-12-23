import type { ReactNode } from "react";
import { Drawer, Space, Typography } from "antd";

export default function ResourceDrawer({
  name,
  icon,
  subtitle,
  description,
  children,
  actions,
  onClose,
}: {
  name: string;
  icon: ReactNode;
  subtitle?: string;
  description?: string;
  children: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
}) {
  return (
    <Drawer
      open
      width="min(100vw, 480px)"
      title={
        <Space style={{ overflowWrap: "anywhere" }}>
          {icon}
          {name}
        </Space>
      }
      onClose={onClose}
      footer={
        actions && (
          <div
            style={{
              textAlign: "end",
              paddingBottom: "env(safe-area-inset-bottom)",
            }}
          >
            {actions}
          </div>
        )
      }
    >
      <div style={{ overflowWrap: "anywhere" }}>
        {subtitle && (
          <Typography.Paragraph type="secondary">
            {subtitle}
          </Typography.Paragraph>
        )}
        {description && (
          <Typography.Paragraph style={{ whiteSpace: "pre-wrap" }}>
            {description}
          </Typography.Paragraph>
        )}
        {children}
      </div>
    </Drawer>
  );
}
