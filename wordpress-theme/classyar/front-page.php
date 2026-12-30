<?php
if (is_user_logged_in()) {
    $user = wp_get_current_user();
    if (!array_intersect(array('administrator', 'classyar_operator', 'classyar_teacher'), (array) $user->roles)) {
        $classes = get_posts(array('post_type' => 'classyar_class', 'post_status' => 'publish', 'numberposts' => -1));
        $assigned = array();
        foreach ($classes as $class) {
            if (classyar_user_can_enter_class($user, $class)) { $assigned[] = $class; }
        }
        if (count($assigned) === 1) {
            wp_safe_redirect(classyar_class_url($assigned[0]->ID));
            exit;
        }
    }
}
get_header();
?>
<main class="classyar-main">
  <h1 class="classyar-heading">ورود به کلاس</h1>
  <?php if (get_theme_mod('classyar_school_name', '')) : ?><p class="classyar-subtitle"><?php echo esc_html(get_theme_mod('classyar_school_name')); ?></p><?php endif; ?>
  <?php if (!is_user_logged_in()) : ?>
    <div class="classyar-notice" style="margin-top:24px">برای ورود به کلاس، وارد حساب خود شوید. <a class="classyar-button" href="<?php echo esc_url(wp_login_url(home_url('/'))); ?>">ورود</a></div>
  <?php else : ?>
    <div class="classyar-class-grid">
      <?php
      $classes = new WP_Query(array('post_type' => 'classyar_class', 'post_status' => 'publish', 'posts_per_page' => 100));
      $visible = 0;
      if ($classes->have_posts()) : while ($classes->have_posts()) : $classes->the_post();
        if (!classyar_user_can_enter_class(wp_get_current_user(), get_post())) { continue; }
        $visible++;
      ?>
        <article class="classyar-class-card"><h2><?php the_title(); ?></h2><a class="classyar-button" href="<?php echo esc_url(classyar_class_url(get_the_ID())); ?>">رفتن به کلاس</a></article>
      <?php endwhile; wp_reset_postdata(); endif; ?>
      <?php if (!$visible) : ?><div class="classyar-notice">کلاسی برای حساب شما ثبت نشده است.</div><?php endif; ?>
    </div>
  <?php endif; ?>
</main>
<?php get_footer(); ?>
