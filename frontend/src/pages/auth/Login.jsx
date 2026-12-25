import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { authAPI } from '../../services/api';
import { useNavigate, useLocation } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Ship, Eye, EyeOff, ArrowRight, Package, Globe, Zap } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import LoadingSpinner from '../../common/LoadingSpinner';

const Login = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const from = location.state?.from?.pathname || null;

  const { register, handleSubmit, watch, formState: { errors } } = useForm({
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (data) => {
    setLoading(true);
    const result = await login(data);
    setLoading(false);
    if (result.success) {
      const dest = from || (result.user?.role === 'admin' || result.user?.is_staff ? '/admin/dashboard' : '/user/dashboard');
      navigate(dest, { replace: true });
    }
  };

  const features = [
    { icon: Package, text: 'End-to-end shipment tracking' },
    { icon: Globe, text: 'Global freight rate management' },
    { icon: Zap, text: 'Real-time operational visibility' },
  ];

  // Sends the reset mail through the endpoint the auth API already exposes.
  const handleForgotPassword = async () => {
    const address = (watch?.('email') || '').trim();
    if (!address) { toast.error('Enter your email address first, then choose Forgot password'); return; }
    try {
      await authAPI.forgotPassword({ email: address });
      toast.success(`If ${address} has an account, a reset link is on its way`);
    } catch {
      // Never reveal whether an address exists.
      toast.success(`If ${address} has an account, a reset link is on its way`);
    }
  };

  return (
    <div className="min-h-screen flex">
      {/* Left panel - branding */}
      <div className="hidden lg:flex lg:w-1/2 bg-primary-900 flex-col justify-between p-12 relative overflow-hidden">
        {/* A great-circle route over a chart grid */}
        <svg aria-hidden="true" className="absolute inset-0 w-full h-full" viewBox="0 0 800 900" preserveAspectRatio="xMidYMid slice" fill="none">
          <g stroke="#7fc4d8" strokeOpacity="0.12">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => <path key={`h${i}`} d={`M0 ${i * 110} Q400 ${i * 110 + 46} 800 ${i * 110}`} />)}
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <path key={`v${i}`} d={`M${i * 114} 0 V900`} />)}
          </g>
          <path d="M70 830 C330 800 640 640 735 215" stroke="#e8572f" strokeWidth="2.5" strokeDasharray="2 9" strokeLinecap="round" />
          <circle cx="70" cy="830" r="6" fill="#e8572f" /><circle cx="735" cy="215" r="6" fill="#e8572f" /><circle cx="735" cy="215" r="15" stroke="#e8572f" strokeOpacity="0.5" />
        </svg>

        {/* Logo */}
        <div className="relative flex items-center gap-3">
          <div className="w-10 h-10 bg-primary-500 rounded-xl flex items-center justify-center">
            <Ship className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-white font-bold text-2xl leading-none">CargoFlo</h1>
            <p className="text-primary-300 text-xs mt-0.5">Intelligent Cargo ERP</p>
          </div>
        </div>

        {/* Main message */}
        <div className="relative">
          <h2 className="text-5xl font-bold text-white mb-6 leading-[1.08] tracking-tight">
            Streamline Your<br />
            Global Logistics<br />
            Operations
          </h2>
          <p className="text-slate-300 text-lg mb-8 leading-relaxed max-w-md">
            Manage freight, track shipments, and optimize your supply chain — all in one powerful platform.
          </p>
          <div className="space-y-4">
            {features.map(({ icon: Icon, text }) => (
              <div key={text} className="flex items-center gap-3">
                <div className="w-8 h-8 bg-primary-700/50 rounded-lg flex items-center justify-center flex-shrink-0">
                  <Icon className="w-4 h-4 text-primary-300" />
                </div>
                <span className="text-slate-300 text-sm">{text}</span>
              </div>
            ))}
          </div>
        </div>

        <div />
      </div>

      {/* Right panel - login form */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-8 bg-white text-slate-900">
        <div className="w-full max-w-md">
          {/* Mobile logo */}
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <div className="w-9 h-9 bg-primary-600 rounded-xl flex items-center justify-center">
              <Ship className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-xl font-bold text-slate-900">CargoFlo</h1>
          </div>

          <div className="mb-8">
            <h2 className="text-3xl font-bold text-slate-900 mb-2">Welcome back</h2>
            <p className="text-slate-500">Sign in to your CargoFlo account</p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
            {/* Email */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Email Address
              </label>
              <input
                type="email"
                autoComplete="email"
                className={`w-full px-4 py-3 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent transition-all ${
                  errors.email ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-slate-50 hover:bg-white'
                }`}
                placeholder="you@company.com"
                {...register('email', {
                  required: 'Email is required',
                  pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: 'Invalid email' },
                })}
              />
              {errors.email && (
                <p className="text-red-500 text-xs mt-1">{errors.email.message}</p>
              )}
            </div>

            {/* Password */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-sm font-medium text-slate-700">Password</label>
                <button type="button" onClick={handleForgotPassword}
                  className="text-xs text-primary-600 hover:text-primary-800 font-medium">
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  className={`w-full px-4 py-3 pr-10 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent transition-all ${
                    errors.password ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-slate-50 hover:bg-white'
                  }`}
                  placeholder="••••••••"
                  {...register('password', {
                    required: 'Password is required',
                    minLength: { value: 6, message: 'Password must be at least 6 characters' },
                  })}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {errors.password && (
                <p className="text-red-500 text-xs mt-1">{errors.password.message}</p>
              )}
            </div>

            {/* Remember me */}
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="remember"
                className="w-4 h-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500"
              />
              <label htmlFor="remember" className="text-sm text-slate-600">
                Keep me signed in
              </label>
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 px-6 py-3 bg-primary-600 hover:bg-primary-700 disabled:bg-primary-400 text-white font-semibold rounded-xl transition-colors text-sm shadow-sm shadow-primary-200"
            >
              {loading ? (
                <LoadingSpinner size="sm" />
              ) : (
                <>
                  Sign In
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {/* Demo credentials hint */}
          <div className="mt-6 p-4 bg-slate-50 rounded-xl border border-slate-100">
            <p className="text-xs font-semibold text-slate-500 mb-2 uppercase tracking-wider">Demo Credentials</p>
            <div className="space-y-1 text-xs text-slate-600">
              <p><span className="font-medium">Admin:</span> admin@cargoflo.com / Admin@123</p>
              <p><span className="font-medium">User:</span> user@cargoflo.com / User@123</p>
            </div>
          </div>

          <p className="text-center text-xs text-slate-400 mt-6">
            © {new Date().getFullYear()} CargoFlo. All rights reserved.
          </p>
        </div>
      </div>
    </div>
  );
};

export default Login;
