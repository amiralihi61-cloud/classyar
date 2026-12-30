<?php get_header(); ?>
<main class="classyar-main">
  <?php while (have_posts()) : the_post(); ?>
    <?php if (is_user_logged_in() && classyar_user_can_enter_class(wp_get_current_user(), get_post())) : ?>
      <h1 class="classyar-heading"><?php the_title(); ?></h1>
      <p class="classyar-subtitle">برای ورود، دکمهٔ زیر را بزنید.</p>
    <?php else : ?>
      <h1 class="classyar-heading">ورود به کلاس</h1>
      <p class="classyar-subtitle">برای مشاهده و ورود به کلاس، ابتدا با حساب مجاز وارد شوید.</p>
    <?php endif; ?>
    <?php classyar_render_room_entry(); ?>
  <?php endwhile; ?>
</main>
<?php get_footer(); ?>
