import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '法律文书脱敏助手 · 交互演示',
  description: '本地优先的中国法律文书脱敏与 Agent 材料发布工作台交互原型。',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
