<?php get_header(); ?>
<main class="classyar-main">
  <h1 class="classyar-heading"><?php bloginfo('name'); ?></h1>
  <p class="classyar-subtitle">کلاس‌های شما</p>
  <div class="classyar-class-grid">
    <?php
    $classes = new WP_Query(array('post_type' => 'classyar_class', 'post_status' => 'publish', 'posts_per_page' => 100));
    if ($classes->have_posts()) : while ($classes->have_posts()) : $classes->the_post();
      if (!is_user_logged_in() || !classyar_user_can_enter_class(wp_get_current_user(), get_post())) { continue; }
    ?>
      <article class="classyar-class-card"><h2><?php the_title(); ?></h2><a class="classyar-button" href="<?php the_permalink(); ?>">رفتن به کلاس</a></article>
    <?php endwhile; wp_reset_postdata(); else : ?>
      <div class="classyar-notice">هنوز کلاسی ساخته نشده است.</div>
    <?php endif; ?>
  </div>
</main>
<?php get_footer(); ?>
