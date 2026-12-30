<?php
if (!defined('ABSPATH')) { exit; }

function classyar_setup() {
    add_theme_support('title-tag');
    add_theme_support('custom-logo', array('height' => 220, 'width' => 420, 'flex-height' => true, 'flex-width' => true));
    add_theme_support('post-thumbnails');
}
add_action('after_setup_theme', 'classyar_setup');

function classyar_roles_and_post_type() {
    if (!get_role('classyar_teacher')) {
        add_role('classyar_teacher', 'مدرس', array('read' => true, 'upload_files' => true, 'edit_classyar_classes' => true, 'edit_published_classyar_classes' => true));
    }
    if (!get_role('classyar_operator')) {
        add_role('classyar_operator', 'اپراتور', array('read' => true));
    }
    $operator = get_role('classyar_operator');
    if ($operator) {
        foreach (array('manage_options', 'list_users', 'edit_users', 'create_users', 'delete_users', 'promote_users', 'install_plugins', 'activate_plugins', 'edit_plugins', 'update_plugins', 'switch_themes', 'edit_theme_options') as $cap) { $operator->remove_cap($cap); }
        foreach (array('manage_classyar_classes', 'manage_classyar_roster', 'edit_classyar_classes', 'edit_others_classyar_classes', 'edit_published_classyar_classes', 'publish_classyar_classes', 'read_private_classyar_classes', 'delete_classyar_classes', 'delete_others_classyar_classes', 'delete_published_classyar_classes') as $cap) { $operator->add_cap($cap); }
    }
    $admin = get_role('administrator');
    if ($admin) {
        foreach (array('manage_classyar_classes', 'manage_classyar_roster', 'edit_classyar_classes', 'read_classyar_class', 'delete_classyar_class', 'edit_others_classyar_classes', 'publish_classyar_classes', 'read_private_classyar_classes', 'delete_classyar_classes', 'delete_others_classyar_classes', 'delete_published_classyar_classes', 'edit_published_classyar_classes') as $cap) {
            $admin->add_cap($cap);
        }
    }
    register_post_type('classyar_class', array(
        'labels' => array('name' => 'کلاس‌ها', 'singular_name' => 'کلاس', 'add_new_item' => 'ساخت کلاس', 'edit_item' => 'ویرایش کلاس', 'all_items' => 'همهٔ کلاس‌ها'),
        'public' => false,
        'publicly_queryable' => true,
        'show_ui' => true,
        'show_in_menu' => false,
        'show_in_rest' => false,
        'has_archive' => false,
        'rewrite' => array('slug' => 'classyar-class'),
        'menu_icon' => 'dashicons-video-alt3',
        'supports' => array('title', 'editor', 'author'),
        'capability_type' => array('classyar_class', 'classyar_classes'),
        'map_meta_cap' => true,
        'capabilities' => array('create_posts' => 'edit_classyar_classes'),
    ));
}
add_action('init', 'classyar_roles_and_post_type');

function classyar_flush_rewrite_rules() {
    classyar_roles_and_post_type();
    flush_rewrite_rules();
    update_option('classyar_rewrite_version', '1');
}
add_action('after_switch_theme', 'classyar_flush_rewrite_rules');

function classyar_maybe_flush_rewrite_rules() {
    if (get_option('classyar_rewrite_version') !== '1') {
        flush_rewrite_rules(false);
        update_option('classyar_rewrite_version', '1');
    }
}
add_action('init', 'classyar_maybe_flush_rewrite_rules', 20);

function classyar_class_url($postId) {
    return add_query_arg(array('post_type' => 'classyar_class', 'p' => (int) $postId), home_url('/'));
}

function classyar_customizer($customize) {
    $customize->add_section('classyar_branding', array('title' => 'هویت مدرسه و کلاس‌یار', 'priority' => 30));
    $customize->add_setting('classyar_school_name', array('default' => '', 'sanitize_callback' => 'sanitize_text_field'));
    $customize->add_control('classyar_school_name', array('label' => 'نام مدرسه', 'section' => 'classyar_branding', 'type' => 'text'));
    $customize->add_setting('classyar_school_logo', array('default' => '', 'sanitize_callback' => 'esc_url_raw'));
    $customize->add_control(new WP_Customize_Image_Control($customize, 'classyar_school_logo', array('label' => 'لوگوی مدرسه', 'section' => 'classyar_branding')));
    foreach (array('classyar_logo_position' => 'جای لوگوی ClassYar', 'classyar_school_logo_position' => 'جای لوگوی مدرسه', 'classyar_school_name_position' => 'جای نام مدرسه') as $setting => $label) {
        $customize->add_setting($setting, array('default' => 'header', 'sanitize_callback' => 'classyar_sanitize_position'));
        $customize->add_control($setting, array('label' => $label, 'section' => 'classyar_branding', 'type' => 'select', 'choices' => array('header' => 'بالای صفحه', 'footer' => 'پایین صفحه', 'hidden' => 'نمایش داده نشود')));
    }
    foreach (array('classyar_logo_width' => 'اندازهٔ لوگوی ClassYar', 'classyar_school_logo_width' => 'اندازهٔ لوگوی مدرسه') as $setting => $label) {
        $customize->add_setting($setting, array('default' => 72, 'sanitize_callback' => 'classyar_sanitize_logo_width'));
        $customize->add_control($setting, array('label' => $label, 'section' => 'classyar_branding', 'type' => 'number', 'input_attrs' => array('min' => 36, 'max' => 320, 'step' => 4)));
    }
}
add_action('customize_register', 'classyar_customizer');

function classyar_sanitize_position($value) { return in_array($value, array('header', 'footer', 'hidden'), true) ? $value : 'header'; }
function classyar_sanitize_logo_width($value) { return max(36, min(320, absint($value))); }
function classyar_normalize_digits($value) { return strtr((string) $value, array('۰'=>'0','۱'=>'1','۲'=>'2','۳'=>'3','۴'=>'4','۵'=>'5','۶'=>'6','۷'=>'7','۸'=>'8','۹'=>'9','٠'=>'0','١'=>'1','٢'=>'2','٣'=>'3','٤'=>'4','٥'=>'5','٦'=>'6','٧'=>'7','٨'=>'8','٩'=>'9')); }

function classyar_lock_student_password_change($allow, $userId) {
    return get_user_meta($userId, '_classyar_student_account', true) ? false : $allow;
}
add_filter('allow_password_reset', 'classyar_lock_student_password_change', 10, 2);
add_filter('show_password_fields', function ($show, $profileUser) {
    return get_user_meta($profileUser->ID, '_classyar_student_account', true) && !current_user_can('manage_options') ? false : $show;
}, 10, 2);

function classyar_brand_items($position) {
    $items = array();
    if (get_theme_mod('classyar_logo_position', 'header') === $position) {
        $logo = get_custom_logo();
        if (!$logo) {
            $logo = '<img src="' . esc_url(get_theme_file_uri('/assets/classyar-logo.webp')) . '" alt="لوگوی کلاس‌یار" class="classyar-default-logo">';
        }
        $items[] = '<span class="classyar-brand-slot">' . wp_kses_post($logo) . '</span>';
    }
    if (get_theme_mod('classyar_school_logo_position', 'header') === $position) {
        $logo = get_theme_mod('classyar_school_logo', '');
        $image = $logo ? '<img src="' . esc_url($logo) . '" alt="لوگوی مدرسه">' : '<span class="classyar-brand-empty" role="img" aria-label="جای لوگوی مدرسه"></span>';
        $items[] = '<span class="classyar-brand-slot classyar-school-logo-size">' . $image . '</span>';
    }
    if (get_theme_mod('classyar_school_name_position', 'header') === $position && get_theme_mod('classyar_school_name', '')) {
        $items[] = '<span class="classyar-school-name">' . esc_html(get_theme_mod('classyar_school_name')) . '</span>';
    }
    return implode('', $items);
}

function classyar_brand_styles() {
    $main = get_theme_mod('classyar_logo_width', 72);
    $school = get_theme_mod('classyar_school_logo_width', 72);
    echo '<style>:root{--classyar-logo-size:' . esc_attr($main) . 'px;--classyar-school-logo-size:' . esc_attr($school) . 'px}.classyar-header .custom-logo{max-width:' . esc_attr($main) . 'px}.classyar-footer .custom-logo{max-width:' . esc_attr($main) . 'px}</style>';
}
add_action('wp_head', 'classyar_brand_styles');

function classyar_register_meta_box() {
    add_meta_box('classyar_members', 'اعضای مجاز کلاس', 'classyar_members_box', 'classyar_class', 'normal', 'high');
}
add_action('add_meta_boxes', 'classyar_register_meta_box');

function classyar_members_box($post) {
    wp_nonce_field('classyar_save_members', 'classyar_members_nonce');
    $members = get_post_meta($post->ID, '_classyar_member_logins', true);
    echo '<p>نام کاربری یا کد ملی هر عضو را در یک خط بنویسید. مدرسِ نویسندهٔ کلاس و مدیران وردپرس دسترسی مدیریتی دارند.</p>';
    echo '<textarea name="classyar_member_logins" rows="8" style="width:100%;direction:ltr;text-align:left">' . esc_textarea(is_string($members) ? $members : '') . '</textarea>';
}

function classyar_save_members($post_id) {
    if (!isset($_POST['classyar_members_nonce']) || !wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['classyar_members_nonce'])), 'classyar_save_members')) { return; }
    if (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) { return; }
    if (!current_user_can('edit_post', $post_id)) { return; }
    $value = isset($_POST['classyar_member_logins']) ? sanitize_textarea_field(wp_unslash($_POST['classyar_member_logins'])) : '';
    update_post_meta($post_id, '_classyar_member_logins', $value);
}
add_action('save_post_classyar_class', 'classyar_save_members');

function classyar_room_role($user) {
    if (in_array('administrator', (array) $user->roles, true) || in_array('classyar_operator', (array) $user->roles, true)) { return 'operator'; }
    if (in_array('classyar_teacher', (array) $user->roles, true)) { return 'teacher'; }
    return 'user';
}

function classyar_user_can_enter_class($user, $post) {
    if (array_intersect(array('administrator', 'classyar_operator'), (array) $user->roles)) { return true; }
    if ((int) $post->post_author === (int) $user->ID && in_array('classyar_teacher', (array) $user->roles, true)) { return true; }
    $members = preg_split('/\R/u', (string) get_post_meta($post->ID, '_classyar_member_logins', true), -1, PREG_SPLIT_NO_EMPTY);
    $login = strtolower($user->user_login);
    foreach ($members as $member) {
        if (strtolower(trim($member)) === $login) { return true; }
    }
    return false;
}

function classyar_create_room_token($user, $post) {
    if (!defined('CLASSYAR_BRIDGE_SECRET') || strlen((string) CLASSYAR_BRIDGE_SECRET) < 32) { return new WP_Error('classyar_secret', 'کلید اتصال کلاس‌یار در wp-config.php تنظیم نشده است.'); }
    $slug = 'wp-class-' . (int) $post->ID;
    $claims = array('wpUserId' => (int) $user->ID, 'displayName' => $user->display_name, 'role' => classyar_room_role($user), 'classSlug' => $slug, 'classTitle' => get_the_title($post), 'returnUrl' => classyar_class_url($post->ID), 'exp' => time() + 90);
    $encoded = rtrim(strtr(base64_encode(wp_json_encode($claims)), '+/', '-_'), '=');
    $signature = rtrim(strtr(base64_encode(hash_hmac('sha256', $encoded, CLASSYAR_BRIDGE_SECRET, true)), '+/', '-_'), '=');
    return $encoded . '.' . $signature;
}

function classyar_room_service_url() {
    $site = wp_parse_url(home_url('/'));
    if (empty($site['scheme']) || !in_array($site['scheme'], array('http', 'https'), true) || empty($site['host'])) { return ''; }
    $host = strpos($site['host'], ':') !== false && $site['host'][0] !== '[' ? '[' . $site['host'] . ']' : $site['host'];
    return $site['scheme'] . '://' . $host . (isset($site['port']) ? ':' . (int) $site['port'] : '') . '/classyar-room';
}

function classyar_render_room_entry() {
    global $post;
    if (!is_user_logged_in()) {
        echo '<div class="classyar-room-entry"><p>برای ورود به کلاس ابتدا وارد حساب خود شوید.</p><a class="classyar-button" href="' . esc_url(wp_login_url(classyar_class_url($post->ID))) . '">ورود به حساب</a></div>';
        return;
    }
    $user = wp_get_current_user();
    if (!classyar_user_can_enter_class($user, $post)) {
        echo '<div class="classyar-room-entry" role="status"><p>این کلاس در فهرست کلاس‌های شما نیست.</p></div>';
        return;
    }
    $service = classyar_room_service_url();
    if (!$service || !defined('CLASSYAR_BRIDGE_SECRET')) {
        echo '<div class="classyar-room-entry" role="status"><p>اتصال کلاس هنوز توسط مدیر سایت پیکربندی نشده است.</p></div>';
        return;
    }
    $token = classyar_create_room_token($user, $post);
    if (is_wp_error($token)) { echo '<div class="classyar-room-entry" role="alert">' . esc_html($token->get_error_message()) . '</div>'; return; }
    echo '<div class="classyar-room-entry"><p>' . esc_html(get_the_title($post)) . '</p><form method="post" action="' . esc_url($service . '/wp-sso') . '"><input type="hidden" name="token" value="' . esc_attr($token) . '"><button class="classyar-button" type="submit">ورود به کلاس</button></form></div>';
}

function classyar_admin_menu() {
    add_menu_page('کلاس‌یار', 'کلاس‌یار', 'manage_classyar_classes', 'classyar', 'classyar_classes_page', 'dashicons-video-alt3', 26);
    add_submenu_page('classyar', 'مدیریت کلاس‌ها', 'کلاس‌ها', 'manage_classyar_classes', 'classyar', 'classyar_classes_page');
    add_submenu_page('classyar', 'مدیریت کاربران کلاس', 'کاربران', 'manage_classyar_roster', 'classyar-users', 'classyar_roster_page');
}
add_action('admin_menu', 'classyar_admin_menu');
add_action('admin_post_classyar_create_class', 'classyar_handle_create_class');
add_action('admin_post_classyar_assign_teacher', 'classyar_handle_assign_teacher');
add_action('admin_post_classyar_save_roster', 'classyar_handle_save_roster');
add_action('admin_post_classyar_remove_roster_member', 'classyar_handle_remove_roster_member');

function classyar_admin_notice($message, $type = 'success') {
    echo '<div class="notice notice-' . esc_attr($type) . ' is-dismissible"><p>' . esc_html($message) . '</p></div>';
}

function classyar_dashboard_page() {
    if (!current_user_can('manage_classyar_classes')) { wp_die('دسترسی ندارید.', '', array('response' => 403)); }
    $classes = wp_count_posts('classyar_class');
    $classCount = (int) ($classes->publish ?? 0) + (int) ($classes->draft ?? 0) + (int) ($classes->private ?? 0);
    $recent = get_posts(array('post_type' => 'classyar_class', 'post_status' => array('publish', 'draft', 'private'), 'numberposts' => 6, 'orderby' => 'modified', 'order' => 'DESC'));
    echo '<div class="wrap"><h1>پیشخوان کلاس‌یار</h1><p>مدیریت کلاس‌ها و اعضای هر کلاس از این بخش انجام می‌شود.</p>';
    echo '<div style="display:flex;gap:16px;flex-wrap:wrap;margin:20px 0"><div class="card" style="min-width:180px;padding:16px"><h2>' . esc_html($classCount) . '</h2><p>کلاس ثبت‌شده</p></div></div>';
    echo '<p><a class="button button-primary" href="' . esc_url(admin_url('admin.php?page=classyar-classes')) . '">مدیریت کلاس‌ها</a> <a class="button" href="' . esc_url(admin_url('admin.php?page=classyar-users')) . '">مدیریت کاربران کلاس</a></p>';
    echo '<h2>کلاس‌های اخیر</h2><table class="widefat striped"><thead><tr><th>نام کلاس</th><th>مدرس</th><th>اعضا</th><th>وضعیت</th><th>مدیریت</th></tr></thead><tbody>';
    if (!$recent) { echo '<tr><td colspan="5">هنوز کلاسی ساخته نشده است.</td></tr>'; }
    foreach ($recent as $class) { $members = preg_split('/\R/u', (string) get_post_meta($class->ID, '_classyar_member_logins', true), -1, PREG_SPLIT_NO_EMPTY); $teacher = get_userdata($class->post_author); echo '<tr><td>' . esc_html($class->post_title) . '</td><td>' . esc_html($teacher ? $teacher->display_name : '—') . '</td><td>' . esc_html(count($members)) . '</td><td>' . esc_html(get_post_status_object($class->post_status)->label) . '</td><td><a href="' . esc_url(get_edit_post_link($class->ID)) . '">ویرایش</a> · <a href="' . esc_url(get_permalink($class->ID)) . '" target="_blank" rel="noopener">صفحهٔ کلاس</a></td></tr>'; }
    echo '</tbody></table></div>';
}

function classyar_handle_create_class() {
    if (!current_user_can('manage_classyar_classes')) { wp_die('دسترسی ندارید.', '', array('response' => 403)); }
    check_admin_referer('classyar_create_class');
    $title = sanitize_text_field(wp_unslash($_POST['class_title'] ?? ''));
    $teacherId = absint($_POST['teacher_id'] ?? 0);
    $teacher = $teacherId ? get_userdata($teacherId) : false;
    if (!$title || ($teacherId && (!$teacher || !in_array('classyar_teacher', (array) $teacher->roles, true)))) { wp_safe_redirect(admin_url('admin.php?page=classyar&error=invalid')); exit; }
    $postId = wp_insert_post(array('post_type' => 'classyar_class', 'post_status' => 'publish', 'post_title' => $title, 'post_author' => $teacher ? $teacher->ID : get_current_user_id()), true);
    if (is_wp_error($postId)) { wp_safe_redirect(admin_url('admin.php?page=classyar&error=create')); exit; }
    wp_safe_redirect(admin_url('admin.php?page=classyar&created=1')); exit;
}

function classyar_handle_assign_teacher() {
    if (!current_user_can('manage_classyar_classes')) { wp_die('دسترسی ندارید.', '', array('response' => 403)); }
    $classId = absint($_POST['class_id'] ?? 0);
    check_admin_referer('classyar_assign_teacher_' . $classId);
    $class = get_post($classId);
    $teacherId = absint($_POST['teacher_id'] ?? 0);
    $teacher = $teacherId ? get_userdata($teacherId) : false;
    if (!$class || $class->post_type !== 'classyar_class' || !current_user_can('edit_post', $classId) || !$teacher || !in_array('classyar_teacher', (array) $teacher->roles, true)) {
        wp_safe_redirect(admin_url('admin.php?page=classyar&error=teacher')); exit;
    }
    $result = wp_update_post(array('ID' => $classId, 'post_author' => $teacherId), true);
    if (is_wp_error($result)) { wp_safe_redirect(admin_url('admin.php?page=classyar&error=teacher')); exit; }
    wp_safe_redirect(admin_url('admin.php?page=classyar&updated=1')); exit;
}

function classyar_parse_roster_row($row) {
    $parts = strpos($row, "\t") !== false ? str_getcsv($row, "\t") : (strpos($row, '،') !== false ? explode('،', $row, 2) : str_getcsv($row, ','));
    $parts = array_map('trim', $parts);
    return array(trim(classyar_normalize_digits($parts[0] ?? '')), sanitize_text_field($parts[1] ?? ''));
}

function classyar_handle_save_roster() {
    if (!current_user_can('manage_classyar_roster')) { wp_die('دسترسی ندارید.', '', array('response' => 403)); }
    check_admin_referer('classyar_save_roster');
    $classId = absint($_POST['class_id'] ?? 0);
    $class = get_post($classId);
    if (!$class || $class->post_type !== 'classyar_class') { wp_safe_redirect(admin_url('admin.php?page=classyar-users&error=class')); exit; }
    $members = preg_split('/\R/u', (string) get_post_meta($classId, '_classyar_member_logins', true), -1, PREG_SPLIT_NO_EMPTY);
    $rows = sanitize_textarea_field(wp_unslash($_POST['roster_rows'] ?? ''));
    if (isset($_POST['national_code'])) { $rows = classyar_normalize_digits(wp_unslash($_POST['national_code'])) . '،' . sanitize_text_field(wp_unslash($_POST['display_name'] ?? '')); }
    $added = 0; $skipped = 0;
    foreach (preg_split('/\R/u', trim($rows), -1, PREG_SPLIT_NO_EMPTY) as $row) {
        list($nationalCode, $displayName) = classyar_parse_roster_row($row);
        if (!preg_match('/^[0-9]{10}$/D', $nationalCode) || !$displayName) { $skipped++; continue; }
        $existing = get_user_by('login', $nationalCode);
        if (!$existing) {
            $userId = wp_insert_user(array('user_login' => $nationalCode, 'user_pass' => $nationalCode, 'display_name' => $displayName, 'role' => 'subscriber'));
            if (is_wp_error($userId)) { $skipped++; continue; }
            update_user_meta($userId, '_classyar_student_account', '1');
            $existing = get_user_by('id', $userId);
        }
        if ($existing && !in_array($existing->user_login, $members, true)) { $members[] = $existing->user_login; $added++; } else { $skipped++; }
    }
    update_post_meta($classId, '_classyar_member_logins', implode("\n", $members));
    wp_safe_redirect(admin_url('admin.php?page=classyar-users&class_id=' . $classId . '&added=' . $added . '&skipped=' . $skipped)); exit;
}

function classyar_handle_remove_roster_member() {
    if (!current_user_can('manage_classyar_roster')) { wp_die('دسترسی ندارید.', '', array('response' => 403)); }
    $classId = absint($_POST['class_id'] ?? 0); $login = sanitize_user(wp_unslash($_POST['member_login'] ?? ''));
    check_admin_referer('classyar_remove_' . $classId . '_' . $login);
    $class = get_post($classId);
    if ($class && $class->post_type === 'classyar_class') {
        $members = preg_split('/\R/u', (string) get_post_meta($classId, '_classyar_member_logins', true), -1, PREG_SPLIT_NO_EMPTY);
        $members = array_values(array_filter($members, function ($member) use ($login) { return trim($member) !== $login; }));
        update_post_meta($classId, '_classyar_member_logins', implode("\n", $members));
    }
    wp_safe_redirect(admin_url('admin.php?page=classyar-users&class_id=' . $classId . '&removed=1')); exit;
}

function classyar_restrict_operator_admin() {
    $user = wp_get_current_user();
    if (!in_array('classyar_operator', (array) $user->roles, true)) { return; }
    global $pagenow;
    if ($pagenow === 'index.php') { wp_safe_redirect(admin_url('admin.php?page=classyar')); exit; }
    $allowed = array('admin.php', 'edit.php', 'post.php', 'post-new.php', 'profile.php', 'admin-ajax.php', 'admin-post.php');
    if (!in_array($pagenow, $allowed, true)) { wp_die('این بخش در دسترس اپراتور نیست.', 'دسترسی محدود', array('response' => 403)); }
    if ($pagenow === 'admin.php' && !in_array(sanitize_key(wp_unslash($_GET['page'] ?? '')), array('classyar', 'classyar-classes', 'classyar-users'), true)) { wp_die('این بخش در دسترس اپراتور نیست.', 'دسترسی محدود', array('response' => 403)); }
    if ($pagenow === 'admin-post.php' && !in_array(sanitize_key(wp_unslash($_REQUEST['action'] ?? '')), array('classyar_create_class', 'classyar_assign_teacher', 'classyar_save_roster', 'classyar_remove_roster_member'), true)) { wp_die('این بخش در دسترس اپراتور نیست.', 'دسترسی محدود', array('response' => 403)); }
    if ($pagenow === 'edit.php' || $pagenow === 'post-new.php') {
        $postType = isset($_GET['post_type']) ? sanitize_key(wp_unslash($_GET['post_type'])) : 'post';
        if ($postType !== 'classyar_class') { wp_die('این بخش در دسترس اپراتور نیست.', 'دسترسی محدود', array('response' => 403)); }
    }
    if ($pagenow === 'post.php') {
        $postId = isset($_GET['post']) ? absint($_GET['post']) : absint($_POST['post_ID'] ?? 0);
        if (!$postId || get_post_type($postId) !== 'classyar_class') { wp_die('این بخش در دسترس اپراتور نیست.', 'دسترسی محدود', array('response' => 403)); }
    }
    if ($pagenow === 'admin-ajax.php' && strpos(sanitize_key(wp_unslash($_REQUEST['action'] ?? '')), 'classyar_') !== 0) { wp_die('این بخش در دسترس اپراتور نیست.', 'دسترسی محدود', array('response' => 403)); }
}
add_action('admin_init', 'classyar_restrict_operator_admin');

function classyar_hide_operator_admin_menus() {
    if (!in_array('classyar_operator', (array) wp_get_current_user()->roles, true)) { return; }
    foreach (array('index.php', 'edit.php', 'upload.php', 'edit.php?post_type=page', 'edit-comments.php', 'themes.php', 'plugins.php', 'users.php', 'tools.php', 'options-general.php', 'profile.php') as $menu) { remove_menu_page($menu); }
}
add_action('admin_menu', 'classyar_hide_operator_admin_menus', 999);

function classyar_classes_page() {
    if (!current_user_can('manage_classyar_classes')) { wp_die('دسترسی ندارید.', '', array('response' => 403)); }
    $classes = get_posts(array('post_type' => 'classyar_class', 'post_status' => array('publish', 'draft', 'private'), 'numberposts' => -1, 'orderby' => 'date', 'order' => 'DESC'));
    $teachers = get_users(array('role' => 'classyar_teacher', 'orderby' => 'display_name', 'order' => 'ASC'));
    echo '<div class="wrap"><h1>مدیریت کلاس‌ها</h1>';
    if (isset($_GET['created'])) { classyar_admin_notice('کلاس ساخته شد. برای دیدن صفحهٔ ورود، روی «مشاهدهٔ صفحه» در جدول کلیک کنید.'); }
    if (isset($_GET['updated'])) { classyar_admin_notice('مدرس کلاس تغییر کرد.'); }
    if (isset($_GET['error'])) { classyar_admin_notice('عملیات انجام نشد؛ نام کلاس و مدرس را بررسی کنید.', 'error'); }
    echo '<p>نام کلاس را وارد کنید؛ سپس کاربران آن را در بخش «کاربران» اضافه کنید.</p><h2>ساخت کلاس</h2><form method="post" action="' . esc_url(admin_url('admin-post.php')) . '" class="card" style="max-width:760px;padding:16px">';
    echo '<input type="hidden" name="action" value="classyar_create_class">'; wp_nonce_field('classyar_create_class');
    echo '<p><label for="class_title"><strong>نام کلاس</strong></label><br><input class="regular-text" required maxlength="120" id="class_title" name="class_title" type="text" placeholder="مثلاً ۸۰۱"></p><p><label for="teacher_id"><strong>مدرس</strong></label><br><select id="teacher_id" name="teacher_id"><option value="0">بعداً انتخاب می‌کنم</option>';
    foreach ($teachers as $teacher) { echo '<option value="' . esc_attr($teacher->ID) . '">' . esc_html($teacher->display_name) . '</option>'; }
    echo '</select></p><p><button class="button button-primary" type="submit">ساخت کلاس</button></p></form>';
    echo '<h2 style="margin-top:28px">فهرست کلاس‌ها</h2><table class="widefat striped"><thead><tr><th>نام کلاس</th><th>مدرس</th><th>اعضا</th><th>وضعیت</th><th>پیوند کلاس</th><th>عملیات</th></tr></thead><tbody>';
    if (!$classes) { echo '<tr><td colspan="6">کلاسی ثبت نشده است.</td></tr>'; }
    foreach ($classes as $class) {
        $members = preg_split('/\R/u', (string) get_post_meta($class->ID, '_classyar_member_logins', true), -1, PREG_SPLIT_NO_EMPTY);
        $teacher = get_userdata($class->post_author);
        echo '<tr><td>' . esc_html($class->post_title) . '</td><td>' . esc_html($teacher && in_array('classyar_teacher', (array) $teacher->roles, true) ? $teacher->display_name : 'تعیین نشده') . '</td><td>' . esc_html(count($members)) . '</td><td>' . esc_html(get_post_status_object($class->post_status)->label) . '</td><td><a href="' . esc_url(classyar_class_url($class->ID)) . '" target="_blank" rel="noopener">مشاهدهٔ صفحه</a></td><td><a href="' . esc_url(get_edit_post_link($class->ID)) . '">ویرایش</a> · <a href="' . esc_url(admin_url('admin.php?page=classyar-users&class_id=' . $class->ID)) . '">مدیریت کاربران</a>';
        if ($teachers) {
            echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"><input type="hidden" name="action" value="classyar_assign_teacher"><input type="hidden" name="class_id" value="' . esc_attr($class->ID) . '">';
            wp_nonce_field('classyar_assign_teacher_' . $class->ID);
            echo '<label class="screen-reader-text" for="teacher-' . esc_attr($class->ID) . '">مدرس ' . esc_html($class->post_title) . '</label><select id="teacher-' . esc_attr($class->ID) . '" name="teacher_id" required><option value="">انتخاب مدرس</option>';
            foreach ($teachers as $teacherOption) { echo '<option value="' . esc_attr($teacherOption->ID) . '" ' . selected((int) $class->post_author, (int) $teacherOption->ID, false) . '>' . esc_html($teacherOption->display_name) . '</option>'; }
            echo '</select> <button class="button button-small">ذخیرهٔ مدرس</button></form>';
        }
        echo '</td></tr>';
    }
    echo '</tbody></table></div>';
}

function classyar_roster_page() {
    if (!current_user_can('manage_classyar_roster')) { wp_die('دسترسی ندارید.', '', array('response' => 403)); }
    $classes = get_posts(array('post_type' => 'classyar_class', 'post_status' => array('publish', 'draft', 'private'), 'numberposts' => -1, 'orderby' => 'title', 'order' => 'ASC'));
    $classId = absint($_GET['class_id'] ?? 0); $class = $classId ? get_post($classId) : null;
    echo '<div class="wrap"><h1>مدیریت کاربران کلاس</h1>';
    if (isset($_GET['added'])) { classyar_admin_notice(absint($_GET['added']) . ' کاربر اضافه شد؛ ' . absint($_GET['skipped'] ?? 0) . ' ردیف تکراری یا نامعتبر نادیده گرفته شد.'); }
    if (isset($_GET['removed'])) { classyar_admin_notice('عضویت کاربر از این کلاس برداشته شد؛ حساب کاربری حذف نشده است.'); }
    if (isset($_GET['error'])) { classyar_admin_notice('کلاس انتخاب‌شده معتبر نیست.', 'error'); }
    echo '<p>کلاس را انتخاب کنید تا اعضای همان کلاس را ببینید، دستی اضافه کنید یا فهرست گروهی وارد کنید.</p><form method="get"><input type="hidden" name="page" value="classyar-users"><label for="class_id"><strong>انتخاب کلاس</strong></label> <select required id="class_id" name="class_id"><option value="">انتخاب کلاس</option>';
    foreach ($classes as $item) { echo '<option value="' . esc_attr($item->ID) . '" ' . selected($classId, $item->ID, false) . '>' . esc_html($item->post_title) . '</option>'; }
    echo '</select> <button class="button">نمایش اعضا</button></form>';
    if ($class && $class->post_type === 'classyar_class') {
        $members = preg_split('/\R/u', (string) get_post_meta($classId, '_classyar_member_logins', true), -1, PREG_SPLIT_NO_EMPTY);
        $memberUsers = $members ? get_users(array('login__in' => $members, 'orderby' => 'display_name', 'order' => 'ASC')) : array();
        echo '<h2 style="margin-top:24px">افزودن یک کاربر</h2><form method="post" action="' . esc_url(admin_url('admin-post.php')) . '" class="card" style="max-width:760px;padding:16px"><input type="hidden" name="action" value="classyar_save_roster"><input type="hidden" name="class_id" value="' . esc_attr($classId) . '">'; wp_nonce_field('classyar_save_roster');
        echo '<p><label for="national_code">کد ملی</label><br><input required inputmode="numeric" pattern="[0-9۰-۹٠-٩]{10}" maxlength="10" name="national_code" id="national_code"></p><p><label for="display_name">نام و نام خانوادگی</label><br><input required class="regular-text" name="display_name" id="display_name"></p><p class="description">حساب تازه با نقش کاربر عادی ساخته می‌شود؛ نام کاربری و گذرواژهٔ اولیه هر دو کد ملی است. گذرواژهٔ حساب موجود تغییر نمی‌کند.</p><button class="button button-primary">افزودن به کلاس</button></form>';
        echo '<h2 style="margin-top:24px">افزودن گروهی</h2><form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"><input type="hidden" name="action" value="classyar_save_roster"><input type="hidden" name="class_id" value="' . esc_attr($classId) . '">'; wp_nonce_field('classyar_save_roster');
        echo '<p><label for="roster_rows">هر سطر: کد ملی، نام و نام خانوادگی</label><br><textarea required id="roster_rows" name="roster_rows" rows="8" class="large-text code" placeholder="0012345678، نام دانش‌آموز"></textarea></p><p class="description">جداکنندهٔ نام و کد می‌تواند ویرگول فارسی، ویرگول انگلیسی یا Tab باشد.</p><button class="button button-primary">افزودن فهرست</button></form>';
        echo '<h2 style="margin-top:24px">اعضای ' . esc_html($class->post_title) . ' (' . esc_html(count($memberUsers)) . ')</h2><table class="widefat striped"><thead><tr><th>نام</th><th>نام کاربری / کد ملی</th><th>نقش ثبت‌شده</th><th>عملیات</th></tr></thead><tbody>';
        if (!$memberUsers) { echo '<tr><td colspan="4">هنوز کاربری به این کلاس اضافه نشده است.</td></tr>'; }
        foreach ($memberUsers as $member) { $roles = array_map(function ($role) { $object = get_role($role); return $object ? translate_user_role($object->name) : $role; }, (array) $member->roles); echo '<tr><td>' . esc_html($member->display_name) . '</td><td>' . esc_html($member->user_login) . '</td><td>' . esc_html(implode(', ', $roles)) . '</td><td><form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"><input type="hidden" name="action" value="classyar_remove_roster_member"><input type="hidden" name="class_id" value="' . esc_attr($classId) . '"><input type="hidden" name="member_login" value="' . esc_attr($member->user_login) . '">'; wp_nonce_field('classyar_remove_' . $classId . '_' . $member->user_login); echo '<button class="button-link-delete" type="submit">برداشتن از کلاس</button></form></td></tr>'; }
        echo '</tbody></table><p class="description">برداشتن عضویت، حساب وردپرس را حذف نمی‌کند و فقط دسترسی این کاربر به همین کلاس را می‌گیرد.</p>';
    }
    echo '</div>';
}

function classyar_enqueue_assets() { wp_enqueue_style('classyar-style', get_stylesheet_uri(), array(), '0.1.0'); }
add_action('wp_enqueue_scripts', 'classyar_enqueue_assets');
