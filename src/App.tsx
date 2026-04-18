import { Toaster } from "sonner";
import { BrowserRouter, Route, Routes } from "react-router-dom";

import { ChatPage } from "@/routes/chat-page";
import { SessionPage } from "@/routes/session-page";

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<ChatPage />} />
        <Route path="/session/:sessionId" element={<SessionPage />} />
        <Route path="/session/:sessionId/agents" element={<SessionPage />} />
      </Routes>
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: "rgba(11, 15, 20, 0.96)",
            color: "var(--text)",
            border: "1px solid var(--border)",
          },
        }}
      />
    </BrowserRouter>
  );
}
