import { createContext, useContext } from "react";
import type { Preview } from "../../api/modules/discussions";
export const Index = createContext({
  project: "",
  rows: [] as Preview[],
  readOnly: true,
  refresh: () => {},
  failed: false,
});
export const useComments = () => useContext(Index);
