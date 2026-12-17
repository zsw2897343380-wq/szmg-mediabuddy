import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router-dom";
import App from "@/app/App";
import { AuthProvider } from "@/features/auth/context/AuthProvider";
import "@/assets/styles/index.css";

const container = document.getElementById("root");

if (!container) {
  throw new Error("未找到根节点 #root");
}

ReactDOM.createRoot(container).render(
  <React.StrictMode>
    <HashRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </HashRouter>
  </React.StrictMode>,
);
