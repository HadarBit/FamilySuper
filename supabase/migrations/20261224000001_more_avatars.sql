-- 16 animal avatars (Noto Emoji) instead of 8.
alter table public.profiles drop constraint if exists profiles_avatar_check;
alter table public.profiles add constraint profiles_avatar_check check (avatar in (
  'fox','cat','dog','bear','panda','frog','bunny','penguin',
  'koala','tiger','lion','monkey','unicorn','hamster','pig','owl'));
