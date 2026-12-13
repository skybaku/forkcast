<?php
// Loaded only in a throwaway, loopback-only WordPress installation.
define('DB_NAME', 'forkcast');
define('DB_USER', 'forkcast');
define('DB_PASSWORD', trim(file_get_contents('/lab/db-secret')));
define('DB_HOST', 'localhost:/lab/mysql.sock');
define('DB_CHARSET','utf8mb4');
define('DB_COLLATE','');
$table_prefix = 'wp_';
define('WP_HOME', 'http://127.0.0.1:8765');
define('WP_SITEURL', WP_HOME);
define('WP_HTTP_BLOCK_EXTERNAL', true);
define('DISABLE_WP_CRON', true);
define('WP_AUTO_UPDATE_CORE', false);
define('AUTOMATIC_UPDATER_DISABLED', true);
define('DISALLOW_FILE_MODS', true);
define('WP_MEMORY_LIMIT', '384M');
define('WP_DEBUG', false);
define('WP_ENVIRONMENT_TYPE', 'local');
if (!defined('ABSPATH')) define('ABSPATH', __DIR__ . '/');
require_once ABSPATH . 'wp-settings.php';
