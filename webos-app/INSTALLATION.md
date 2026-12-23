# Installer HyperTube sur une TV LG

Il faut une TV LG de 2018 ou plus récente (webOS 4 minimum), un ordinateur sur le même réseau que la TV et le fichier `com.hypertube.tv_1.0.0_all.ipk`.

1. Créer un compte développeur LG gratuit sur https://webostv.developer.lge.com
2. Sur la TV, dans le LG Content Store, installer l'application **Developer Mode**.
3. L'ouvrir, se connecter avec ce compte, puis activer **Dev Mode Status**. La TV redémarre.
4. Rouvrir **Developer Mode** et activer **Key Server**. Noter l'adresse IP et la « passphrase » affichées.
5. Sur l'ordinateur, installer **webOS Dev Manager** : https://github.com/webosbrew/dev-manager-desktop/releases
6. Dans webOS Dev Manager, ajouter la TV (**Add Device**, mode développeur) avec l'adresse IP et la passphrase.
7. Dans l'onglet **Apps**, cliquer sur **Install** et choisir le fichier `.ipk`.

HyperTube apparaît ensuite avec les autres applications de la TV. Pour se connecter : **Connexion**, puis scanner le QR code avec un téléphone.

**Important :** le mode développeur a une durée limitée. Il faut ouvrir l'application Developer Mode de temps en temps et cliquer sur **EXTEND** avant la fin du temps affiché. Sinon, la TV désactive le mode développeur et supprime HyperTube : il faut alors le réinstaller.
