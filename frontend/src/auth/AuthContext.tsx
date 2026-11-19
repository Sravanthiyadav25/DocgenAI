import { createContext, useContext, useState, type ReactNode } from "react";
import {
  api,
  clearSession,
  storeSession,
  storeUser,
  TOKEN_KEYS,
} from "../api/client";
import type { LoginRequest, SignupRequest, TokenResponse, User } from "../types";

interface AuthContextValue {
  user: User | null;
  login: (payload: LoginRequest) => Promise<User>;
  signup: (payload: SignupRequest) => Promise<User>;
  logout: () => void;
  updateUser: (user: User) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function restoreUser(): User | null {
  const raw = localStorage.getItem(TOKEN_KEYS.user);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(restoreUser);

  async function authenticate(promise: Promise<{ data: TokenResponse }>): Promise<User> {
    const { data } = await promise;
    storeSession(data);
    setUser(data.user);
    return data.user;
  }

  function login(payload: LoginRequest): Promise<User> {
    return authenticate(api.post<TokenResponse>("/auth/login", payload));
  }

  function signup(payload: SignupRequest): Promise<User> {
    return authenticate(api.post<TokenResponse>("/auth/signup", payload));
  }

  function logout(): void {
    clearSession();
    setUser(null);
  }

  function updateUser(nextUser: User): void {
    storeUser(nextUser);
    setUser(nextUser);
  }

  return (
    <AuthContext.Provider value={{ user, login, signup, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
