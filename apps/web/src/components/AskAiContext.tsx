"use client";

import { createContext, useContext } from "react";

/** Opens the Ask AI panel, optionally with the user's question pre-filled. */
export const AskAiContext = createContext<(prefill?: string) => void>(() => {});
export const useOpenAskAi = () => useContext(AskAiContext);
