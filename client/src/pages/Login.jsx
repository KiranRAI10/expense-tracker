import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import AuthShell from "../components/AuthShell";

const Login = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await login(email, password);
      navigate("/");
    } catch (err) {
      setError(err.response?.data?.message || "Login failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Log in to see where you stand."
      footer={
        <>
          Don't have an account?{" "}
            <Link to="/register" className="font-medium text-ledger hover:underline">
              Sign up
            </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="mt-7">
        {error && (
          <div role="alert" className="mb-1 rounded-lg bg-rust/10 px-3 py-2 text-sm text-rust">
            {error}
          </div>
        )}

          <div className="mt-5">
            <label htmlFor="email" className="field-label">Email</label>
            <input id="email" autoComplete="email" className="field"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com" />
          </div>

          <div className="mt-5">
            <label htmlFor="password" className="field-label">Password</label>
            <input id="password" autoComplete="current-password" className="field"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••" />
          </div>

        <button type="submit" disabled={submitting} className="btn-primary mt-7 w-full !py-2.5">
          {submitting ? "Logging in…" : "Log in"}
        </button>
      </form>
    </AuthShell>
  );
};

export default Login;
