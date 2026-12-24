/**
 * FXS PROXY — PM2 Ecosystem Configuration
 * Author: SIFAT
 *
 * Start 24/7 on Ubuntu/Debian VPS:
 *   pm2 start ecosystem.config.cjs
 *   pm2 save
 *   pm2 startup
 */

module.exports = {
  apps: [
    {
      name: 'fxs-proxy',
      script: './proxy-server.mjs',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '256M',
      restart_delay: 3000,
      kill_timeout: 5000,
      env: {
        NODE_ENV: 'production',
        PORT: 8080,
        BIND_HOST: '0.0.0.0',
        REQUIRE_AUTH: 'true',
      },
      // Log rotation friendly output (never logs passwords or headers)
      out_file: './logs/fxs-proxy-out.log',
      error_file: './logs/fxs-proxy-error.log',
      merge_logs: true,
      time: true,
    },
  ],
};
