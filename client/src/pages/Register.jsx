import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import AuthShell from "../components/AuthShell";

const Register = () => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const { register } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await register(name, email, password);
      navigate("/");
    } catch (err) {
      setError(err.response?.data?.message || "Registration failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Create your account"
      subtitle="Start tracking in a couple of minutes."
      footer={
        <>
          Already have an account?{" "}
            <Link to="/login" className="font-medium text-ledger hover:underline">
              Log in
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
            <label htmlFor="name" className="field-label">Name</label>
            <input id="name" autoComplete="name" className="field"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Jordan Rivera" />
          </div>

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
            <input id="password" autoComplete="new-password" className="field"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters" />
          </div>

        <button type="submit" disabled={submitting} className="btn-primary mt-7 w-full !py-2.5">
          {submitting ? "Creating account…" : "Create account"}
        </button>
      </form>
    </AuthShell>
  );
};

export default Register;
