import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useTranslation } from 'react-i18next';
import { Button, Input } from '../../../components/ui';
import { authStore } from '../../../stores/authStore';
import { announceToScreenReader } from '../../../utils/accessibility';

const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

type LoginFormData = z.infer<typeof loginSchema>;

const LoginPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const login = authStore((state) => state.login);
  const error = authStore((state) => state.error);
  const isLoading = authStore((state) => state.isLoading);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data: LoginFormData) => {
    try {
      await login(data.email, data.password);
      announceToScreenReader(t('auth.loginSuccess'));
      navigate('/dashboard');
    } catch (err) {
      announceToScreenReader(t('auth.invalidCredentials'), 'assertive');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-primary-50 to-primary-100 px-4">
      <a href="#main-content" className="skip-link">
        {t('accessibility.skipToContent')}
      </a>
      <main id="main-content" className="w-full max-w-md">
        <div className="card animate-fade-in">
          <div className="text-center mb-8">
            <h1 className="text-3xl font-bold text-gray-900 mb-2">{t('common.appName')}</h1>
            <p className="text-gray-600">{t('auth.login')}</p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <Input
              type="email"
              label={t('auth.email')}
              placeholder={t('auth.email')}
              error={errors.email?.message}
              {...register('email')}
              autoComplete="email"
              required
              aria-required="true"
            />

            <Input
              type="password"
              label={t('auth.password')}
              placeholder={t('auth.password')}
              error={errors.password?.message}
              {...register('password')}
              autoComplete="current-password"
              required
              aria-required="true"
            />

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-600" role="alert">
                {error}
              </div>
            )}

            <Button type="submit" variant="primary" className="w-full" isLoading={isLoading}>
              {t('auth.login')}
            </Button>
          </form>

          <div className="mt-6 text-center">
            <p className="text-sm text-gray-600">
              {t('auth.dontHaveAccount')}{' '}
              <Link to="/register" className="text-primary-600 hover:text-primary-700 font-medium">
                {t('auth.register')}
              </Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
};

export default LoginPage;

