<?php
// Administrative actions executed with PHP CLI in the isolated copy only.
if (PHP_SAPI !== 'cli') exit(1);
define("FORKCAST_TASK", $argv[1]);
define("FORKCAST_PLUGIN", $argv[2] ?? "");
$_SERVER += [
    'HTTP_HOST'=>'127.0.0.1:8765', 'SERVER_NAME'=>'127.0.0.1',
    'SERVER_PORT'=>8765, 'SERVER_PROTOCOL'=>'HTTP/1.1',
    'REQUEST_METHOD'=>'GET', 'REQUEST_URI'=>'/', 'REMOTE_ADDR'=>'127.0.0.1',
];
if (FORKCAST_TASK === 'install') define('WP_INSTALLING', true);
require_once '/lab/site/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/admin.php';

function result($data) {
    echo "\nFC_JSON=" . json_encode($data, JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES) . "\n";
}
function check_ok($value) {
    if (is_wp_error($value)) throw new Exception($value->get_error_code());
    return $value;
}
$plugins = [
    'wc'=>'woocommerce/woocommerce.php',
    'paypal'=>'woocommerce-paypal-payments/woocommerce-paypal-payments.php',
    'woopay'=>'woocommerce-payments/woocommerce-payments.php'
];
if (FORKCAST_TASK === 'install') {
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    if (is_blog_installed()) throw new Exception('Expected an empty site');
    $site = wp_install('WooCommerce', 'local_editor', 'test@example.invalid', false, '', bin2hex(random_bytes(32)));
    if (empty($site['user_id'])) throw new Exception('Installation failed');
    result(['wordpress'=>get_bloginfo('version')]);
    exit;
}
wp_set_current_user(1);
switch (FORKCAST_TASK) {
case 'activate':
    $id = $plugins[FORKCAST_PLUGIN];
    check_ok(activate_plugin($id));
    if (!is_plugin_active($id)) throw new Exception("Could not activate $id");
    result(['activated'=>$id]);
    break;
case 'disable-paypal':
    deactivate_plugins($plugins['paypal']);
    if (is_plugin_active($plugins['paypal'])) throw new Exception('PayPal is still active');
    result(['deactivated'=>$plugins['paypal']]);
    break;
case 'catalog':
    // Import a simple product using the exact SKU, name and prices in the official fixture.
    WC_Install::create_pages();
    $csv = fopen(WP_PLUGIN_DIR . '/woocommerce/sample-data/sample_products.csv', 'r');
    $fields = fgetcsv($csv);
    $sample = null;
    while (($line = fgetcsv($csv)) !== false) {
        $row = array_combine($fields, $line);
        if ($row['SKU'] === 'woo-beanie') { $sample = $row; break; }
    }
    fclose($csv);
    if (!$sample) throw new Exception('Missing sample SKU');
    $p = new WC_Product_Simple();
    $p->set_name($sample['Name']);
    $p->set_sku($sample['SKU']);
    $p->set_regular_price($sample['Regular price']);
    $p->set_sale_price($sample['Sale price']);
    $p->set_status('publish');
    $p->set_short_description($sample['Short description']);
    $media = wp_upload_bits('beanie.jpg', null, file_get_contents(WP_PLUGIN_DIR . '/woocommerce/assets/images/previews/beanie.jpg'));
    if (!empty($media['error'])) throw new Exception('Product media import failed');
    $image = check_ok(wp_insert_attachment(['post_mime_type'=>'image/jpeg','post_title'=>$sample['Name'],'post_status'=>'inherit'], $media['file'], 0, true));
    wp_update_attachment_metadata($image, wp_generate_attachment_metadata($image, $media['file']));
    $p->set_image_id($image);
    $id = $p->save();
    update_option('woocommerce_currency','USD');
    update_option('woocommerce_calc_taxes','no');
    update_option('woocommerce_enable_ajax_add_to_cart','no');
    update_option('woocommerce_cart_redirect_after_add','no');
    update_option('show_on_front','page');
    update_option('page_on_front',wc_get_page_id('shop'));
    result(['sample'=>$sample['SKU'],'productId'=>$id,'cartId'=>wc_get_page_id('cart')]);
    break;
case 'inventory':
    $list = [];
    foreach ($plugins as $name=>$file) {
        $list[$name] = ['active'=>is_plugin_active($file),'version'=>get_plugin_data(WP_PLUGIN_DIR.'/'.$file,false,false)['Version']];
    }
    result(['wp'=>get_bloginfo('version'),'plugins'=>$list]);
    break;
default: throw new Exception('Unknown action');
}
