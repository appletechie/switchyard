# Browser runtime

The image includes Debian Chromium and fonts. Switchyard pins headless mode and disables both prefetch and first-use downloads. The browser uses its own sandbox and the existing network proxy. The app still runs as a non-root user with all capabilities dropped, no privilege escalation and a read-only root filesystem.

The Compose service loads [a derivative](chromium-seccomp.json) of the [Moby default profile](https://github.com/moby/profiles/blob/a0fa70805f742f7da15b367770d802ea2a86c68b/seccomp/default.json) under the [Apache 2.0 license](LICENSE.moby). The four added rules permit Chromium's chroot call inside a user namespace, unshare with CLONE_NEWUSER, and clone for user, PID or combined user/PID/network namespaces. They apply to all processes in the app container. No host capabilities are added. The clone exceptions target architectures with flags in the first argument. This deployment is tested on Linux amd64.

Rebase the profile when updating Docker. Hosts must support unprivileged user namespaces. Verify page rendering and search on a throwaway deployment before upgrading. Keep the browser sandbox enabled if a host disallows namespace creation.
