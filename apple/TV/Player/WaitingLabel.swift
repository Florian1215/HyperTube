import UIKit

final class WaitingLabel {
    private let label = UILabel()
    private let panel = UIVisualEffectView(effect: UIBlurEffect(style: .dark))

    var text: String? {
        didSet {
            label.text = text
            panel.isHidden = text == nil
        }
    }

    func attach(to view: UIView) {
        label.font = HTFont.uiBold(34)
        label.textColor = .white
        label.textAlignment = .center
        label.numberOfLines = 0
        panel.isHidden = text == nil
        panel.layer.cornerRadius = 40
        panel.clipsToBounds = true
        panel.translatesAutoresizingMaskIntoConstraints = false
        label.translatesAutoresizingMaskIntoConstraints = false
        panel.contentView.addSubview(label)
        view.addSubview(panel)
        NSLayoutConstraint.activate([
            panel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            panel.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            panel.widthAnchor.constraint(lessThanOrEqualToConstant: 1100),
            label.topAnchor.constraint(equalTo: panel.topAnchor, constant: 40),
            label.bottomAnchor.constraint(equalTo: panel.bottomAnchor, constant: -40),
            label.leadingAnchor.constraint(equalTo: panel.leadingAnchor, constant: 50),
            label.trailingAnchor.constraint(equalTo: panel.trailingAnchor, constant: -50),
        ])
    }
}
