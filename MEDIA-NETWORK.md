# تنظیم ارتباط رسانه‌ای ClassYar

صدای زنده با WebRTC کار می‌کند. STUN برای بعضی شبکه‌ها کافی نیست؛ برای عبور از NAT و فایروال، یک سرویس TURN مانند coturn لازم است.

در تنظیمات coturn، قابلیت REST API و `static-auth-secret` را فعال کنید. سپس این متغیرها را فقط در محیط اجرای سرور تنظیم کنید:

```text
CLASSYAR_TURN_URLS=turn:turn.example.org:3478?transport=udp,turn:turn.example.org:3478?transport=tcp,turns:turn.example.org:5349?transport=tcp
CLASSYAR_TURN_SECRET=<same-secret-configured-in-coturn>
```

سرور برای هر کاربر نام کاربری و اعتبار یک‌ساعته تولید می‌کند؛ راز مشترک coturn به مرورگر فرستاده نمی‌شود. بعد از تنظیم متغیرها، سرویس ClassYar را راه‌اندازی مجدد کنید. بدون TURN، اتصال مستقیم فقط در شبکه‌هایی کار می‌کند که مسیر WebRTC را باز می‌گذارند.

در صورت نیاز به سرورهای STUN/TURN سفارشی، `CLASSYAR_ICE_SERVERS` می‌تواند یک آرایهٔ JSON از سرورهای ICE باشد؛ برای TURN در محیط واقعی، روش اعتبار یک‌بارمصرف بالا را به‌کار ببرید.
