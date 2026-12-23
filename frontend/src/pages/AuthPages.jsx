import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';
import { LogIn, UserPlus, User, Mail, Shield, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { extractErrorMessage } from '../utils/formatters.js';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const from = location.state?.from || '/matches/demo';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const user = await login(email.trim(), password);
      toast.success(`Welcome back, ${user.name}!`);
      navigate(from, { replace: true });
    } catch (err) {
      setError(extractErrorMessage(err, 'Invalid email or password.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-14">
      <div className="card p-7 space-y-5">
        <div className="text-center space-y-1">
          <div className="w-11 h-11 rounded-xl bg-pitch-500/15 border border-pitch-500/35 flex items-center justify-center mx-auto">
            <LogIn className="w-5 h-5 text-pitch-400" />
          </div>
          <h1 className="text-xl font-bold text-white pt-1">Sign in to Krikbuzz Live</h1>
          <p className="text-xs text-slate-400">Predict overs, join fan chat, and track your rank.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5" htmlFor="login-email">
              Email Address
            </label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5" htmlFor="login-password">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="input-field"
            />
          </div>

          {error && (
            <div className="rounded-lg bg-rose-950/50 border border-rose-500/40 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <div className="pt-3 border-t border-navy-700/80 text-center text-xs text-slate-400">
          Don&apos;t have an account?{' '}
          <Link to="/signup" className="text-pitch-400 font-semibold hover:underline">
            Create a fan account
          </Link>
        </div>
      </div>
    </div>
  );
}

export function SignupPage() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const user = await signup(name.trim(), email.trim(), password);
      toast.success(`Account created! Welcome, ${user.name}`);
      navigate('/matches/demo', { replace: true });
    } catch (err) {
      setError(extractErrorMessage(err, 'Could not create account.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-14">
      <div className="card p-7 space-y-5">
        <div className="text-center space-y-1">
          <div className="w-11 h-11 rounded-xl bg-pitch-500/15 border border-pitch-500/35 flex items-center justify-center mx-auto">
            <UserPlus className="w-5 h-5 text-pitch-400" />
          </div>
          <h1 className="text-xl font-bold text-white pt-1">Join Krikbuzz Live</h1>
          <p className="text-xs text-slate-400">All public registrations are created with the Fan role.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5" htmlFor="signup-name">
              Full Name
            </label>
            <input
              id="signup-name"
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Aarav Fan"
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5" htmlFor="signup-email">
              Email Address
            </label>
            <input
              id="signup-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5" htmlFor="signup-password">
              Password
            </label>
            <input
              id="signup-password"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="input-field"
            />
          </div>

          {error && (
            <div className="rounded-lg bg-rose-950/50 border border-rose-500/40 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
            {submitting ? 'Creating account...' : 'Create account'}
          </button>
        </form>

        <div className="pt-3 border-t border-navy-700/80 text-center text-xs text-slate-400">
          Already have an account?{' '}
          <Link to="/login" className="text-pitch-400 font-semibold hover:underline">
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}

export function ProfilePage() {
  const { user, logout, isAdmin } = useAuth();
  const navigate = useNavigate();

  if (!user) return null;

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 space-y-5">
      <div className="card p-6 space-y-5">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-pitch-500/20 border border-pitch-500/40 flex items-center justify-center">
            <User className="w-7 h-7 text-pitch-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">{user.name}</h1>
            <div className="flex items-center gap-2 text-sm text-slate-400 mt-0.5">
              <Mail className="w-3.5 h-3.5" />
              {user.email}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-2">
          <div className="rounded-lg bg-navy-900 border border-navy-700 p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Role</div>
            <div className="mt-1 inline-flex items-center gap-1.5 text-sm font-bold text-white capitalize">
              <Shield className="w-4 h-4 text-pitch-400" />
              {user.role}
            </div>
          </div>
          <div className="rounded-lg bg-navy-900 border border-navy-700 p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">User ID</div>
            <div className="mt-1 text-xs font-mono text-slate-300 truncate">{user.id}</div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <Link to="/predictions" className="btn-primary">
            View My Predictions
          </Link>
          {isAdmin && (
            <Link to="/admin" className="btn-secondary">
              Open Admin Dashboard
            </Link>
          )}
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/');
            }}
            className="btn-secondary text-rose-400 ml-auto"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
